import { decodeVersionedPackageJson } from "@r_masseater/kestrion/npm";
import { baseRevision } from "@r_masseater/msch-workspace/base-revision";
import { manifestTexts } from "@r_masseater/msch-workspace/manifest-texts";
import type { problemsInFiles } from "@r_masseater/msch-workspace/scanned-files";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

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

/** @hime5 msch.package-versions.subject-format */
const SUBJECT_FORMAT = "--format=%H%x00%s";

/** @hime5 msch.package-versions.field-separator */
const FIELD_SEPARATOR = "\0";

/** @hime5 msch.package-versions.commit-field */
const COMMIT_FIELD = 0;

/** @hime5 msch.package-versions.subject-field */
const SUBJECT_FIELD = 1;

/** @hime5 msch.package-versions.package */
type Package = Pick<Parameters<Parameters<typeof problemsInFiles>[2]>[0], "file"> & {
  readonly name: string;
  readonly version: string;
  readonly text: string;
};

const releaseCommit = (line: string): Option.Option<string> => {
  const fields = Str.split(line, FIELD_SEPARATOR);
  return pipe(
    Arr.get(fields, SUBJECT_FIELD),
    Option.filter(Str.startsWith(RELEASE_PREFIX)),
    Option.flatMap(() => Arr.get(fields, COMMIT_FIELD)),
  );
};

const latestRelease = (log: Option.Option<string>): Option.Option<string> =>
  pipe(
    log,
    Option.map(Str.linesIterator),
    Option.flatMap((lines) => Arr.findFirst(Arr.fromIterable(lines), releaseCommit)),
  );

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
export const checkPackageVersions = Effect.fn(function* checkPackageVersions(root: string) {
  const files = yield* RepositoryFiles;
  const base = yield* baseRevision(root);
  if (Option.isNone(base)) {
    return [];
  }
  const log = yield* files.gitOutput(root, ["log", `${base.value}..HEAD`, SUBJECT_FORMAT]);
  const compareTo = pipe(
    latestRelease(log),
    Option.getOrElse(() => base.value),
  );
  const packages = yield* packagesIn(root);
  const changed = yield* files.changedFiles(root, compareTo);
  const found = yield* Effect.forEach(
    pipe(
      packages,
      Arr.filter(({ file }) => Arr.contains(changed, file)),
    ),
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
});
