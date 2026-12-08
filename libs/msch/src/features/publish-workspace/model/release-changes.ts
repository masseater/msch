import { outputOf } from "@r_masseater/node-repo/github-workflow";
import { DEPENDENCY_SECTIONS, namesIn } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson, decodeVersionedPackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { manifestTexts } from "#/shared/lib/manifest-texts.ts";
import type { ManifestText } from "#/shared/lib/manifest-texts.ts";

import { bumpOf, nextVersion, strongestOf } from "./bump.ts";
import type { Edit, Moved } from "./crate-versions.ts";
import { reachCommits, tagCommit } from "./history.ts";
import { isVersioned, tagOf } from "./manifest.ts";

/** @hime5 msch.release-changes.unshipped Matches changed paths that never reach the npm tarball, such as tests, fixtures and agent or changelog Markdown, so a commit touching only those does not call for a release. */
const UNSHIPPED =
  /(?:\.test\.[\w.]+$|(?:^|\/)(?:fixtures|__tests__|tests?)\/|(?:^|\/)(?:AGENTS|CLAUDE|CHANGELOG)\.md$)/u;

/** @hime5 msch.release-changes.record-separator ASCII record separator placed before each commit in the git log format, so the log can be split into one record per commit. */
const RECORD = "\u001E";

/** @hime5 msch.release-changes.unit-separator ASCII unit separator placed between a commit's message and its changed file list in the git log format. */
const UNIT = "\u001F";

/** @hime5 msch.release-changes.last-segment Matches the final path segment with its leading slash, so removing it from a manifest path leaves the workspace directory. */
const LAST_SEGMENT = /\/?[^/]*$/u;

/** @hime5 msch.release-changes.root Repository root directory, used when a manifest sits at the top level and as the starting point for collecting manifests. */
const ROOT = ".";

/** @hime5 msch.release-changes.version-field Captures the text around the value of the version key in package.json, so the raised version can be substituted without reformatting the rest of the file. */
const VERSION_FIELD = /(?<field>"version"\s*:\s*")[^"]*(?<end>")/u;

/** @hime5 msch.release-changes.files-part Index of the changed-files part within one commit record after splitting on the unit separator. */
const FILES_PART = 1;

/** @hime5 msch.release-changes.lookup-concurrency How many workspaces are checked at once when looking up release tags and reading their git logs. */
const LOOKUP_CONCURRENCY = 4;

interface Package {
  readonly file: string;
  readonly directory: string;
  readonly name: string;
  readonly version: string;
  readonly text: string;
  readonly depends: readonly string[];
}

interface Released {
  readonly pack: Package;
  readonly since: string;
}

interface Hidden {
  readonly directory: string;
  readonly depends: readonly string[];
}

type HiddenPackages = ReadonlyMap<string, Hidden>;

/** @internal */
export interface Raise extends Moved {
  readonly name: string;
  readonly manifest: Edit;
}

const directoryOf = (file: string): string =>
  pipe(
    Str.replace(LAST_SEGMENT, "")(file),
    Option.liftPredicate(Str.isNonEmpty),
    Option.getOrElse(() => ROOT),
  );

/** @internal */
export const isShipped = (file: string): boolean => !UNSHIPPED.test(file);

const packageAt = ({ file, text }: ManifestText): Option.Option<Package> =>
  pipe(
    decodeVersionedPackageJson(text),
    Option.filter((manifest) => manifest.private !== true && isVersioned(manifest)),
    Option.map((manifest): Package => ({
      file,
      directory: directoryOf(file),
      name: manifest.name,
      version: manifest.version,
      text,
      depends: namesIn(manifest, DEPENDENCY_SECTIONS),
    })),
  );

const hiddenAt = ({ file, text }: ManifestText): Option.Option<readonly [string, Hidden]> =>
  pipe(
    decodePackageJson(text),
    Option.filter((manifest) => manifest.private === true),
    Option.flatMap((manifest) =>
      Option.map(Option.fromUndefinedOr(manifest.name), (name): readonly [string, Hidden] => [
        name,
        { directory: directoryOf(file), depends: namesIn(manifest, DEPENDENCY_SECTIONS) },
      ]),
    ),
  );

const hiddenOf =
  (hidden: HiddenPackages) =>
  (name: string): readonly Hidden[] =>
    Option.toArray(Option.fromUndefinedOr(hidden.get(name)));

const reach = (
  hidden: HiddenPackages,
  names: readonly string[],
  seen: ReadonlySet<string>,
): ReadonlySet<string> => {
  const fresh = pipe(
    names,
    Arr.filter((name) => hidden.has(name) && !seen.has(name)),
    Arr.dedupe,
  );
  if (Arr.isReadonlyArrayEmpty(fresh)) {
    return seen;
  }
  const depends = pipe(
    fresh,
    Arr.flatMap(hiddenOf(hidden)),
    Arr.flatMap(({ depends: own }) => own),
  );
  return reach(hidden, depends, new Set([...seen, ...fresh]));
};

const bundledDirectories = (hidden: HiddenPackages, pack: Package): readonly string[] =>
  pipe(
    [...reach(hidden, pack.depends, new Set())],
    Arr.flatMap(hiddenOf(hidden)),
    Arr.map(({ directory }) => directory),
  );

const under =
  (paths: readonly string[]) =>
  (file: string): boolean =>
    pipe(
      paths,
      Arr.some((path) => path === ROOT || file === path || Str.startsWith(`${path}/`)(file)),
    );

const shippedIn =
  (paths: readonly string[]) =>
  (files: string): boolean =>
    pipe(
      Str.split(files, "\n"),
      Arr.map(Str.trim),
      Arr.some((file) => Str.isNonEmpty(file) && under(paths)(file) && isShipped(file)),
    );

/** @internal */
export const shippedMessages = (log: string, paths: readonly string[]): readonly string[] =>
  pipe(
    Str.split(log, RECORD),
    Arr.flatMap((record) => {
      const parts = Str.split(record, UNIT);
      return pipe(
        Arr.get(parts, FILES_PART),
        Option.filter(shippedIn(paths)),
        Option.map(() => Str.trim(Arr.headNonEmpty(parts))),
        Option.toArray,
      );
    }),
  );

/** @internal */
export const withVersion = (text: string, version: string): string =>
  Str.replace(VERSION_FIELD, `$<field>${version}$<end>`)(text);

const git = (args: readonly string[]): ReturnType<typeof outputOf> =>
  outputOf({ command: "git", args });

const raiseFor =
  (pack: Package) =>
  (to: string): Raise => ({
    name: pack.name,
    directory: pack.directory,
    from: pack.version,
    to,
    manifest: { path: pack.file, text: withVersion(pack.text, to) },
  });

const releasedOf = Effect.fn("publish.releasedOf")(function* releasedOf(pack: Package) {
  const since = yield* tagCommit(tagOf(pack));
  if (Option.isNone(since)) {
    yield* Effect.logInfo(`${pack.name} ${pack.version} is not out yet, so it is released first`);
  }
  return pipe(
    since,
    Option.map((commit): Released => ({ pack, since: commit })),
  );
});

const raiseOf = Effect.fn("publish.raiseOf")(function* raiseOf(
  hidden: HiddenPackages,
  head: string,
  { pack, since }: Released,
) {
  const paths = [pack.directory, ...bundledDirectories(hidden, pack)];
  const format = `--format=${RECORD}%B${UNIT}`;
  const log = yield* git(["log", format, "--name-only", `${since}..${head}`, "--", ...paths]);
  const bumps = pipe(shippedMessages(log, paths), Arr.map(bumpOf));
  return pipe(
    strongestOf(bumps),
    Option.flatMap((bump) => nextVersion(pack.version, bump)),
    Option.map(raiseFor(pack)),
  );
});

/** @internal */
export const raisesAt = Effect.fn("publish.raisesAt")(function* raisesAt(head: string) {
  const listed = yield* manifestTexts(ROOT);
  const manifests = pipe(
    listed,
    Arr.filter(({ file }) => isShipped(file)),
  );
  const hidden: HiddenPackages = new Map(
    pipe(
      manifests,
      Arr.flatMap((manifest) => Option.toArray(hiddenAt(manifest))),
    ),
  );
  const packages = pipe(
    manifests,
    Arr.flatMap((manifest) => Option.toArray(packageAt(manifest))),
  );
  const looked = yield* Effect.forEach(packages, releasedOf, { concurrency: LOOKUP_CONCURRENCY });
  const released = Arr.getSomes(looked);
  yield* reachCommits(
    head,
    pipe(
      released,
      Arr.map(({ since }) => since),
    ),
  );
  const found = yield* Effect.forEach(released, (entry) => raiseOf(hidden, head, entry), {
    concurrency: LOOKUP_CONCURRENCY,
  });
  return Arr.getSomes(found);
});
