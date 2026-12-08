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

/**
 * Rule that reports a dependency written as a version range instead of an exact version.
 * @hime5 msch.exact-versions.rule
 */
const RULE: RuleName = "version-range";

/**
 * pnpm settings file whose catalogs hold dependency versions too.
 * @hime5 msch.exact-versions.workspace-file
 */
const WORKSPACE_FILE = "pnpm-workspace.yaml";

/**
 * Matches an npm alias specifier and captures the version written after the aliased package.
 * @hime5 msch.exact-versions.alias
 */
const ALIAS = /^npm:(?:@[^/@]+\/)?[^@]+@(?<version>.+)$/u;

/**
 * Matches a specifier that starts with a protocol such as workspace or catalog, which is not a
 * range to pin.
 * @hime5 msch.exact-versions.protocol
 */
const PROTOCOL = /^[a-z+]+:/u;

/**
 * Character that marks a specifier as a path or a git reference rather than a version.
 * @hime5 msch.exact-versions.path-like
 */
const PATH_LIKE = "/";

/**
 * Git pathspecs that leave vendored and generated manifests out of the scan.
 * @hime5 msch.exact-versions.excluded
 */
const EXCLUDED: readonly string[] = [
  ":(exclude,attr:linguist-vendored)",
  ":(exclude,attr:linguist-generated)",
];

/**
 * Explains why a range must become the exact version the lockfile resolves, and that publishing
 * widens it again.
 * @hime5 msch.exact-versions.message
 */
const MESSAGE =
  "is a range. The lockfile decides the version anyway, so a range only lets the next install move it without a diff. Write the exact version the lockfile resolves; `msch publish` widens `dependencies` and `peerDependencies` to `^` in the published package.";

/** Gives the version part of a specifier, looking through an npm alias. */
const versionOf = (specifier: string): string =>
  Option.getOrElse(groupOf("version")(ALIAS.exec(specifier)), () => specifier);

/**
 * Tells whether a specifier allows more than one version, ignoring protocols and paths.
 * @internal
 */
export const isRange = (specifier: string): boolean => {
  const version = versionOf(specifier);
  return (
    !PROTOCOL.test(version) && !Str.includes(PATH_LIKE)(version) && semver.valid(version) === null
  );
};

/**
 * Reports each specifier of a file that allows more than one version, at its position in the
 * source.
 */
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

/** Finds the line of a package in a pnpm catalog. */
const catalogPattern = ({ name }: Specified): RegExp =>
  new RegExp(`^\\s+["']?${quoted(name)}["']?:`, "mu");

/** Reports the ranged dependencies of one package.json. */
const manifestProblems = (entry: Listed, source: string): readonly Problem[] =>
  problemsFor(entry.file, source, manifestPattern)(manifestSpecifiers(source));

/** Lists the dependencies of the default catalog and every named catalog. */
const catalogSpecifiers = (settings: Fields): readonly Specified[] => [
  ...specifiedIn(settings["catalog"]),
  ...pipe(fieldsOf(settings["catalogs"]), Rec.values, Arr.flatMap(specifiedIn)),
];

/** Reports the ranged entries of the catalogs in the workspace settings, if the file exists. */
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

/**
 * Reports every dependency in the manifests and catalogs of a repository that is not pinned to one
 * version, so installs never move silently.
 * @internal
 */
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
