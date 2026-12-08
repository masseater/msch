import { decodeVersionedPackageJson } from "@r_masseater/node-repo/kestrion/npm";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { baseRevision } from "#/shared/lib/base-revision.ts";
import { manifestTexts } from "#/shared/lib/manifest-texts.ts";

/** @hime5 msch.package-versions.rule Rule name of findings about a published version changed by hand in a pull request. */
const RULE: RuleName = "hand-set-version";
/** @hime5 msch.package-versions.unversioned Placeholder version of a workspace that was never published, so raising it from there is a first release. */
const UNVERSIONED = "0.0.0";

/** @hime5 msch.package-versions.first-line One-based line reported when a manifest has no version line. */
const FIRST_LINE = 1;

/** @hime5 msch.package-versions.first-column One-based column every finding points at. */
const FIRST_COLUMN = 1;

/** @hime5 msch.package-versions.read-concurrency How many manifests are read from git revisions at once. */
const READ_CONCURRENCY = 16;

interface Package {
  readonly file: string;
  readonly name: string;
  readonly version: string;
  readonly text: string;
}

const packageAt = (file: string, text: string): Option.Option<Package> =>
  pipe(
    decodeVersionedPackageJson(text),
    Option.filter(({ private: hidden }) => hidden !== true),
    Option.map(({ name, version }): Package => ({ file, name, version, text })),
  );

const releasedAt = (name: string, text: Option.Option<string>): Option.Option<string> =>
  pipe(
    text,
    Option.flatMap(decodeVersionedPackageJson),
    Option.filter((manifest) => manifest.name === name && manifest.version !== UNVERSIONED),
    Option.map(({ version }) => version),
  );

const versionLine = (text: string): number =>
  pipe(
    Str.split(text, "\n"),
    Arr.findFirstIndex((line) => Str.includes('"version"')(line)),
    Option.match({ onNone: () => FIRST_LINE, onSome: (index) => index + FIRST_LINE }),
  );

const message = ({ name, version }: Package, before: string): string =>
  `the version of ${name} changed from ${before} to ${version} by hand. \`msch publish propose\` raises the versions of changed workspaces in its own pull request when they are published, so two changes never claim the same version. Keep ${before} here.`;

const packagesIn = (
  root: string,
): Effect.Effect<
  readonly Package[],
  Effect.Error<ReturnType<typeof manifestTexts>>,
  Effect.Services<ReturnType<typeof manifestTexts>>
> =>
  manifestTexts(root).pipe(
    Effect.map(Arr.flatMap(({ file, text }) => Option.toArray(packageAt(file, text)))),
  );

/** @internal */
export const checkPackageVersions = Effect.fn("checkPackageVersions")(
  function* checkPackageVersions(root: string) {
    const files = yield* RepositoryFiles;
    const base = yield* baseRevision(root);
    if (Option.isNone(base)) {
      return [];
    }
    const packages = yield* packagesIn(root);
    const found = yield* Effect.forEach(
      packages,
      (pack) =>
        Effect.map(files.readAtRevision(root, base.value, pack.file), (before) =>
          pipe(
            releasedAt(pack.name, before),
            Option.filter((version) => version !== pack.version),
            Option.map((version): Problem => ({
              file: files.join(root, pack.file),
              line: versionLine(pack.text),
              column: FIRST_COLUMN,
              rule: RULE,
              message: message(pack, version),
            })),
            Option.toArray,
          ),
        ),
      { concurrency: READ_CONCURRENCY },
    );
    return Arr.flatten(found);
  },
);
