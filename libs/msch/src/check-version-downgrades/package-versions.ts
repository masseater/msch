import { decodeVersionedPackageJson } from "@r_masseater/node-repo/kestrion/npm";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { baseRevision } from "#/base-revision.ts";
import { manifestTexts } from "#/manifest-texts.ts";

/** @hime5 msch.package-versions.rule */
const RULE: RuleName = "hand-set-version";
/** @hime5 msch.package-versions.unversioned */
const UNVERSIONED = "0.0.0";

/** @hime5 msch.package-versions.first-line */
const FIRST_LINE = 1;

/** @hime5 msch.package-versions.first-column */
const FIRST_COLUMN = 1;

/** @hime5 msch.package-versions.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.package-versions.release-prefix */
const RELEASE_PREFIX = "chore(release):";

/** @hime5 msch.package-versions.head-revision */
const HEAD_REVISION = "HEAD";

/** @hime5 msch.package-versions.package */
interface Package {
  readonly file: string;
  readonly name: string;
  readonly version: string;
  readonly text: string;
}

const isReleaseOnly = (messages: readonly string[]): boolean => {
  const nonEmpty = pipe(messages, Arr.map(Str.trim), Arr.filter(Str.isNonEmpty));
  return (
    Arr.isReadonlyArrayNonEmpty(nonEmpty) &&
    pipe(nonEmpty, Arr.every(Str.startsWith(RELEASE_PREFIX)))
  );
};

const compareRevision = (base: string, messages: readonly string[]): string => {
  if (isReleaseOnly(messages)) {
    return HEAD_REVISION;
  }
  return base;
};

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
    const messages = yield* files.commitMessages(root, base.value);
    const compareTo = compareRevision(base.value, messages);
    const packages = yield* packagesIn(root);
    const found = yield* Effect.forEach(
      packages,
      (pack) =>
        Effect.map(files.readAtRevision(root, compareTo, pack.file), (before) =>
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
