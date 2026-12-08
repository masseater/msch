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

/**
 * Matches changed paths that never reach the npm tarball, such as tests, fixtures and agent or
 * changelog Markdown, so a commit touching only those does not call for a release.
 * @hime5 msch.release-changes.unshipped
 */
const UNSHIPPED =
  /(?:\.test\.[\w.]+$|(?:^|\/)(?:fixtures|__tests__|tests?)\/|(?:^|\/)(?:AGENTS|CLAUDE|CHANGELOG)\.md$)/u;

/**
 * ASCII record separator placed before each commit in the git log format, so the log can be split
 * into one record per commit.
 * @hime5 msch.release-changes.record-separator
 */
const RECORD = "\u001E";

/**
 * ASCII unit separator placed between a commit's message and its changed file list in the git log
 * format.
 * @hime5 msch.release-changes.unit-separator
 */
const UNIT = "\u001F";

/**
 * Matches the final path segment with its leading slash, so removing it from a manifest path leaves
 * the workspace directory.
 * @hime5 msch.release-changes.last-segment
 */
const LAST_SEGMENT = /\/?[^/]*$/u;

/**
 * Repository root directory, used when a manifest sits at the top level and as the starting point
 * for collecting manifests.
 * @hime5 msch.release-changes.root
 */
const ROOT = ".";

/**
 * Captures the text around the value of the version key in package.json, so the raised version can
 * be substituted without reformatting the rest of the file.
 * @hime5 msch.release-changes.version-field
 */
const VERSION_FIELD = /(?<field>"version"\s*:\s*")[^"]*(?<end>")/u;

/**
 * Index of the changed-files part within one commit record after splitting on the unit separator.
 * @hime5 msch.release-changes.files-part
 */
const FILES_PART = 1;

/**
 * How many workspaces are checked at once when looking up release tags and reading their git logs.
 * @hime5 msch.release-changes.lookup-concurrency
 */
const LOOKUP_CONCURRENCY = 4;

/**
 * A published workspace read from its package.json, with the manifest text kept so the raised
 * version can be written back in place.
 */
interface Package {
  readonly file: string;
  readonly directory: string;
  readonly name: string;
  readonly version: string;
  readonly text: string;
  readonly depends: readonly string[];
}

/**
 * A published workspace whose current version already has a release tag, paired with the commit
 * that tag points at as the start of its unreleased history.
 */
interface Released {
  readonly pack: Package;
  readonly since: string;
}

/**
 * A private workspace that is bundled into the packages depending on it, so its changes count
 * toward their releases.
 */
interface Hidden {
  readonly directory: string;
  readonly depends: readonly string[];
}

/**
 * Private workspaces keyed by package name, used to follow dependencies from a published workspace
 * into the code it bundles.
 */
type HiddenPackages = ReadonlyMap<string, Hidden>;

/**
 * One workspace's planned version change for the release pull request, with the rewritten
 * package.json that carries it.
 * @internal
 */
export interface Raise extends Moved {
  readonly name: string;
  readonly manifest: Edit;
}

/**
 * Gives the workspace folder holding a manifest, falling back to the repository root when the
 * manifest is at the top level.
 */
const directoryOf = (file: string): string =>
  pipe(
    Str.replace(LAST_SEGMENT, "")(file),
    Option.liftPredicate(Str.isNonEmpty),
    Option.getOrElse(() => ROOT),
  );

/**
 * Reads a manifest as a releasable workspace when it is public and carries a version, and skips
 * everything else.
 */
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

/**
 * Reads a manifest as a named private workspace with its folder and dependencies, so code bundled
 * from it can be traced.
 */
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

/**
 * Looks up the private workspace registered under a package name, giving nothing for a name that is
 * not one.
 */
const hiddenOf =
  (hidden: HiddenPackages) =>
  (name: string): readonly Hidden[] =>
    Option.toArray(Option.fromUndefinedOr(hidden.get(name)));

/**
 * Collects every private workspace reachable through dependencies from the given names, walking
 * transitively until no new one appears.
 */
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

/**
 * Lists the folders of the private workspaces a published package bundles, so commits there also
 * raise its version.
 */
const bundledDirectories = (hidden: HiddenPackages, pack: Package): readonly string[] =>
  pipe(
    [...reach(hidden, pack.depends, new Set())],
    Arr.flatMap(hiddenOf(hidden)),
    Arr.map(({ directory }) => directory),
  );

/**
 * Tells whether a file lies inside any of the given folders, treating the repository root as
 * containing everything.
 */
const under =
  (paths: readonly string[]) =>
  (file: string): boolean =>
    pipe(
      paths,
      Arr.some((path) => path === ROOT || file === path || Str.startsWith(`${path}/`)(file)),
    );

/**
 * Tells whether a commit's changed-file list touches a file that ships to npm under the given
 * folders.
 */
const shippedIn =
  (paths: readonly string[]) =>
  (files: string): boolean =>
    pipe(
      Str.split(files, "\n"),
      Arr.map(Str.trim),
      Arr.some((file) => Str.isNonEmpty(file) && under(paths)(file) && !UNSHIPPED.test(file)),
    );

/**
 * Keeps the messages of the commits in a git log that changed a file shipped from the given
 * folders, the input for deciding the version raise.
 * @internal
 */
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

/**
 * Rewrites only the version value of package.json text, leaving every other field and the
 * formatting untouched.
 * @internal
 */
export const withVersion = (text: string, version: string): string =>
  Str.replace(VERSION_FIELD, `$<field>${version}$<end>`)(text);

/** Runs a git command in the repository and returns its output. */
const git = (args: readonly string[]): ReturnType<typeof outputOf> =>
  outputOf({ command: "git", args });

/** Builds the planned change of a workspace to a new version, including its rewritten manifest. */
const raiseFor =
  (pack: Package) =>
  (to: string): Raise => ({
    name: pack.name,
    directory: pack.directory,
    from: pack.version,
    to,
    manifest: { path: pack.file, text: withVersion(pack.text, to) },
  });

/**
 * Finds the commit of a workspace's current release tag, logging and skipping a version that is not
 * published yet so the publish workflow releases it first.
 */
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

/**
 * Reads the commits since a workspace's last release that touched its shipped files or bundled code
 * and turns the largest Conventional Commit change among them into a new version.
 */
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

/**
 * Works out, for every published workspace, how far the given commit moves its version past its
 * last release, fetching missing history first.
 * @internal
 */
export const raisesAt = Effect.fn("publish.raisesAt")(function* raisesAt(head: string) {
  const manifests = yield* manifestTexts(ROOT);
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
