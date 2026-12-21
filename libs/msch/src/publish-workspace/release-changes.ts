import { DEPENDENCY_SECTIONS, RUNTIME_SECTIONS, namesIn } from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson, decodeVersionedPackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";

import { manifestTexts } from "#/manifest-texts.ts";
import type { ManifestText } from "#/manifest-texts.ts";

import { bumpOf, nextVersion, strongestOf } from "./bump.ts";
import { catalogMessages, pathEntries } from "./change-log.ts";
import type { LogEntry } from "./change-log.ts";
import type { Edit, Moved } from "./crate-versions.ts";
import { publishedBase, reachCommits, releaseCommit, rootCommit } from "./history.ts";
import { withVersion } from "./json-field.ts";
import { isVersioned, tagOf } from "./manifest.ts";

/** @hime5 msch.release-changes.unshipped */
const UNSHIPPED_DIRS = new Set(["fixtures", "__tests__", "test", "tests"]);

/** @hime5 msch.release-changes.unshipped-docs */
const UNSHIPPED_DOCS = new Set(["AGENTS.md", "CLAUDE.md", "CHANGELOG.md"]);

/** @hime5 msch.release-changes.root */
const ROOT = ".";

/** @hime5 msch.release-changes.files-part */
const FILES_PART = 1;

/** @hime5 msch.release-changes.workspace-protocol */
const WORKSPACE_PROTOCOL = "workspace:";

/** @hime5 msch.release-changes.lookup-concurrency */
const LOOKUP_CONCURRENCY = 4;

/**
 * @hime5 msch.release-changes.package
 * @internal
 */
export interface Package {
  readonly file: string;
  readonly directory: string;
  readonly name: string;
  readonly version: string;
  readonly base: string;
  readonly out: boolean;
  readonly text: string;
  readonly depends: readonly string[];
  readonly requires: readonly string[];
}

/** @hime5 msch.release-changes.released */
interface Released {
  readonly pack: Package;
  readonly since: string;
}

/** @hime5 msch.release-changes.hidden */
interface Hidden {
  readonly directory: string;
  readonly depends: readonly string[];
}

/** @hime5 msch.release-changes.hidden-packages */
type HiddenPackages = ReadonlyMap<string, Hidden>;

/**
 * @hime5 msch.release-changes.followed
 * @internal
 */
export interface Followed {
  readonly name: string;
  readonly paths: readonly string[];
}

/** @hime5 msch.release-changes.scope */
interface Scope {
  readonly hidden: HiddenPackages;
  readonly followed: Followed;
}

/**
 * @hime5 msch.release-changes.raise
 * @internal
 */
export interface Raise extends Moved {
  readonly name: string;
  readonly manifest: Edit;
}

const partsOf = (file: string): readonly string[] =>
  pipe(file, Str.split("/"), Arr.filter(Str.isNonEmpty));

const directoryOf = (file: string): string => {
  const dirs = Arr.dropRight(partsOf(file), FILES_PART);
  if (Arr.isReadonlyArrayEmpty(dirs)) {
    return ROOT;
  }
  return Arr.join(dirs, "/");
};

/** @internal */
export const isShipped = (file: string): boolean => {
  const parts = partsOf(file);
  const name = Option.getOrElse(Arr.last(parts), () => "");
  if (UNSHIPPED_DOCS.has(name)) {
    return false;
  }
  if (Str.includes(".test.")(name) && !Str.endsWith(".test.")(name)) {
    return false;
  }
  return !pipe(
    Arr.dropRight(parts, FILES_PART),
    Arr.some((segment) => UNSHIPPED_DIRS.has(segment)),
  );
};

const workspaceRequirements = (manifest: PackageJson): readonly string[] =>
  pipe(
    RUNTIME_SECTIONS,
    Arr.flatMap((section) => Rec.toEntries(manifest[section] ?? {})),
    Arr.filter(([, specifier]) => Str.startsWith(WORKSPACE_PROTOCOL)(specifier)),
    Arr.map(([name]) => name),
  );

const packageAt = ({ file, text }: ManifestText): Option.Option<Package> =>
  pipe(
    decodeVersionedPackageJson(text),
    Option.filter((manifest) => manifest.private !== true && isVersioned(manifest)),
    Option.map((manifest): Package => ({
      file,
      directory: directoryOf(file),
      name: manifest.name,
      version: manifest.version,
      base: manifest.version,
      out: false,
      text,
      depends: namesIn(manifest, DEPENDENCY_SECTIONS),
      requires: workspaceRequirements(manifest),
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

/** @internal */
export const shippedMessages = (
  entries: readonly LogEntry[],
  paths: readonly string[],
): readonly string[] =>
  pipe(
    entries,
    Arr.filter(({ files }) =>
      pipe(
        files,
        Arr.some((file) => under(paths)(file) && isShipped(file)),
      ),
    ),
    Arr.map(({ message }) => message),
  );

/** @internal */
export const raiseFor =
  (pack: Package) =>
  (to: string): Raise => ({
    name: pack.name,
    directory: pack.directory,
    from: pack.version,
    to,
    manifest: { path: pack.file, text: withVersion(pack.text, to) },
  });

const supersededOnNpm = (pack: Package): boolean => !pack.out && pack.base !== pack.version;

const releaseOf = Effect.fn(function* releaseOf(pack: Package) {
  if (supersededOnNpm(pack)) {
    return Option.none<string>();
  }
  return yield* releaseCommit(tagOf(pack), pack);
});

const releasedOf = Effect.fn(function* releasedOf(head: string, pack: Package) {
  const since = yield* releaseOf(pack);
  if (Option.isSome(since)) {
    return Option.some<Released>({ pack, since: since.value });
  }
  if (pack.base === pack.version && !pack.out) {
    yield* Effect.logInfo(`${pack.name} ${pack.version} is not out yet, so it is released first`);
    return Option.none<Released>();
  }
  yield* Effect.logInfo(
    `${pack.name} ${pack.version} has no release in this repository and npm holds ${pack.base}, so every commit since the first counts`,
  );
  const root = yield* rootCommit(head);
  return Option.some<Released>({ pack, since: root });
});

const followedBy = (followed: Followed, pack: Package): readonly string[] => {
  if (pack.name !== followed.name) {
    return [];
  }
  return followed.paths;
};

const raiseOf = Effect.fn(function* raiseOf(scope: Scope, head: string, { pack, since }: Released) {
  const paths = [
    pack.directory,
    ...bundledDirectories(scope.hidden, pack),
    ...followedBy(scope.followed, pack),
  ];
  const entries = yield* pathEntries(paths, since, head);
  const moved = yield* catalogMessages(pack.text, since, head);
  const bumps = pipe([...shippedMessages(entries, paths), ...moved], Arr.map(bumpOf));
  return pipe(
    strongestOf(bumps),
    Option.flatMap((bump) => nextVersion(pack.base, bump)),
    Option.map(raiseFor(pack)),
  );
});

const withPublishedBase = Effect.fn(function* withPublishedBase(pack: Package) {
  const { base, out } = yield* publishedBase(pack);
  return { ...pack, base, out } satisfies Package;
});

const repositoryPackages = Effect.fn(function* repositoryPackages() {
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
  const packages = yield* Effect.forEach(
    pipe(
      manifests,
      Arr.flatMap((manifest) => Option.toArray(packageAt(manifest))),
    ),
    withPublishedBase,
    { concurrency: LOOKUP_CONCURRENCY },
  );
  return { hidden, packages };
});

const ownRaises = Effect.fn(function* ownRaises(
  head: string,
  scope: Scope,
  packages: readonly Package[],
) {
  const looked = yield* Effect.forEach(packages, (pack) => releasedOf(head, pack), {
    concurrency: LOOKUP_CONCURRENCY,
  });
  const released = Arr.getSomes(looked);
  yield* reachCommits(
    head,
    pipe(
      released,
      Arr.map(({ since }) => since),
    ),
  );
  const found = yield* Effect.forEach(released, (entry) => raiseOf(scope, head, entry), {
    concurrency: LOOKUP_CONCURRENCY,
  });
  return {
    released: pipe(
      released,
      Arr.map(({ pack }) => pack),
    ),
    raises: Arr.getSomes(found),
  };
});

/** @internal */
export const ownRaisesAt = Effect.fn(function* ownRaisesAt(head: string, followed: Followed) {
  const { hidden, packages } = yield* repositoryPackages();
  const { released, raises } = yield* ownRaises(head, { hidden, followed }, packages);
  return { packages, released, raises };
});

/** @internal */
export const changedSinceRelease = Effect.fn(function* changedSinceRelease(
  head: string,
  followed: Followed,
  names: readonly string[],
) {
  const { hidden, packages } = yield* repositoryPackages();
  const named = pipe(
    packages,
    Arr.filter(({ name }) => Arr.contains(names, name)),
  );
  const { raises } = yield* ownRaises(head, { hidden, followed }, named);
  return pipe(
    raises,
    Arr.map(({ name }) => name),
  );
});
