import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { groupOf } from "@r_masseater/node-repo/text";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";
import semver from "semver";

import { scanText } from "#/shared/lib/scanned-files.ts";
import type { Listed } from "#/shared/lib/scanned-files.ts";
import { positionOf } from "#/shared/lib/text-position.ts";
import {
  manifestSpecifiers,
  fieldsOf,
  manifestPattern,
  offsetIn,
  quoted,
  specifiedIn,
} from "#/shared/package/index.ts";
import type { Fields, Specified } from "#/shared/package/index.ts";
import { workspaceManifest } from "#/shared/workspace/index.ts";

/** @hime5 msch.exact-versions.rule Rule that reports a dependency written as a version range instead of an exact version. */
const RULE: RuleName = "version-range";

/** @hime5 msch.exact-versions.workspace-file pnpm settings file whose catalogs hold dependency versions too. */
const WORKSPACE_FILE = "pnpm-workspace.yaml";

/** @hime5 msch.exact-versions.alias Matches an npm alias specifier and captures the version written after the aliased package. */
const ALIAS = /^npm:(?:@[^/@]+\/)?[^@]+@(?<version>.+)$/u;

/** @hime5 msch.exact-versions.protocol Matches a specifier that starts with a protocol such as workspace or catalog, which is not a range to pin. */
const PROTOCOL = /^[a-z+]+:/u;

/** @hime5 msch.exact-versions.path-like Character that marks a specifier as a path or a git reference rather than a version. */
const PATH_LIKE = "/";

/** @hime5 msch.exact-versions.excluded Git pathspecs that leave vendored and generated manifests out of the scan. */
const EXCLUDED: readonly string[] = [
  ":(exclude,attr:linguist-vendored)",
  ":(exclude,attr:linguist-generated)",
];

/** @hime5 msch.exact-versions.message Explains why a range must become the exact version the lockfile resolves, and that publishing widens it again. */
const MESSAGE =
  "is a range. The lockfile decides the version anyway, so a range only lets the next install move it without a diff. Write the exact version the lockfile resolves; `msch publish` widens `dependencies` and `peerDependencies` to `^` in the published package.";

const versionOf = (specifier: string): string =>
  Option.getOrElse(groupOf("version")(ALIAS.exec(specifier)), () => specifier);

/** @internal */
export const isRange = (specifier: string): boolean => {
  const version = versionOf(specifier);
  return (
    !PROTOCOL.test(version) && !Str.includes(PATH_LIKE)(version) && semver.valid(version) === null
  );
};

const problemsFor =
  (file: string, source: string, pattern: (found: Specified) => RegExp) =>
  (found: readonly Specified[]): readonly Problem[] =>
    pipe(
      found,
      Arr.filter(({ specifier }) => isRange(specifier)),
      Arr.map((range): Problem => ({
        file,
        ...positionOf(source)(offsetIn(source)(pattern(range))),
        rule: RULE,
        message: `\`${range.name}\` \`${range.specifier}\` ${MESSAGE}`,
      })),
    );

const catalogPattern = ({ name }: Specified): RegExp =>
  new RegExp(`^\\s+["']?${quoted(name)}["']?:`, "mu");

const manifestProblems = (entry: Listed, source: string): readonly Problem[] =>
  problemsFor(entry.file, source, manifestPattern)(manifestSpecifiers(source));

const catalogSpecifiers = (settings: Fields): readonly Specified[] => [
  ...specifiedIn(settings["catalog"]),
  ...pipe(fieldsOf(settings["catalogs"]), Rec.values, Arr.flatMap(specifiedIn)),
];

const catalogProblems = Effect.fn("catalogProblems")(function* catalogProblems(root: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, WORKSPACE_FILE);
  const settings = yield* workspaceManifest(root);
  const source = yield* files.readFile(file);
  return pipe(
    Option.all({ settings, source }),
    Option.map(({ settings: held, source: text }) =>
      problemsFor(file, text, catalogPattern)(catalogSpecifiers(fieldsOf(held))),
    ),
    Option.getOrElse((): readonly Problem[] => []),
  );
});

/** @internal */
export const checkExactVersions = Effect.fn("checkExactVersions")(function* checkExactVersions(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const manifests = yield* files.matchingFiles(root, [
    `:(glob)**/${PACKAGE_JSON_FILE}`,
    ...EXCLUDED,
  ]);
  const listed = pipe(
    manifests,
    Arr.map((name): Listed => ({ name, file: files.join(root, name) })),
  );
  const fromManifests = yield* scanText(listed, manifestProblems);
  const fromCatalogs = yield* catalogProblems(root);
  return [...fromManifests, ...fromCatalogs];
});
