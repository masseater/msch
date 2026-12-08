import { installedPackages, workspaceClosure } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Order, Record as Rec, String as Str, pipe } from "effect";

import { workspaceDirectories } from "#/shared/workspace/index.ts";

/**
 * Path separator used to tell which workspace a listed file lies in.
 * @hime5 msch.units.path-separator
 */
const SEPARATOR = "/";

/**
 * Character between a file and its digest in the lines a cache key is hashed from.
 * @hime5 msch.units.field-separator
 */
const FIELD_SEPARATOR = "\0";

/**
 * Character that joins the lines a cache key is hashed from.
 * @hime5 msch.units.line-separator
 */
const LINE_SEPARATOR = "\n";

/**
 * Digest of a file that cannot be read and the path of the repository root.
 * @hime5 msch.units.empty
 */
const EMPTY = "";

/**
 * Number of files and workspaces read at once while building units.
 * @hime5 msch.units.read-concurrency
 */
const READ_CONCURRENCY = 16;

/**
 * Matches JavaScript and TypeScript sources, which are counted to size a unit.
 * @hime5 msch.units.source-file
 */
const SOURCE_FILE = /\.[cm]?[jt]sx?$/u;

/**
 * Matches root config files, tsconfig files and .gitignore, which affect every unit and so enter
 * the shared key.
 * @hime5 msch.units.shared-config
 */
const SHARED_CONFIG = /^(?:[^/]+\.config\.[cm]?[jt]s|tsconfig(?:\.[^/]+)?\.json|\.gitignore)$/u;

/**
 * Name of the unit holding the files outside every workspace.
 * @hime5 msch.units.root-unit
 */
export const ROOT_UNIT = ".";

/**
 * Part of the repository checked as one, with its paths, the cache key of its inputs and its source
 * count.
 */
export interface Unit {
  readonly name: string;
  readonly paths: readonly string[];
  readonly key: string;
  readonly sources: number;
}

/**
 * A workspace with its source count, the digest of its files, its installed packages and the
 * workspaces it depends on.
 */
interface Member {
  readonly name: string;
  readonly sources: number;
  readonly digest: string;
  readonly installed: readonly string[];
  readonly closure: readonly string[];
}

/** A listed file and the digest of its content. */
type Entry = readonly [file: string, digest: string];

/** Listed files of a repository grouped by the workspace that owns them. */
interface Listing {
  readonly root: string;
  readonly names: readonly string[];
  readonly owned: Readonly<Record<string, readonly Entry[]>>;
}

/** Finds the workspace a file belongs to, or the root unit when none holds it. */
const memberOf =
  (names: readonly string[]) =>
  (file: string): string =>
    pipe(
      names,
      Arr.findFirst((name) => Str.startsWith(`${name}${SEPARATOR}`)(file)),
      Option.getOrElse(() => ROOT_UNIT),
    );

/** Writes a file and its digest as one line of a cache key. */
const entryOf = ([file, digest]: Entry): string => `${file}${FIELD_SEPARATOR}${digest}`;

/** Reads the digest of a listed file, empty when it cannot be read. */
const digested = Effect.fn("digested")(function* digested(root: string, file: string) {
  const files = yield* RepositoryFiles;
  const digest = yield* files.hashFile(files.join(root, file));
  return [file, Option.getOrElse(digest, () => EMPTY)] as const;
});

/** Hashes lines into one cache key. */
const hashed = (lines: readonly string[]): Effect.Effect<string, never, RepositoryFiles> =>
  Effect.gen(function* hashLines() {
    const files = yield* RepositoryFiles;
    return yield* files.hash(Arr.join(lines, LINE_SEPARATOR));
  });

/** Lists the files and digests a workspace owns. */
const ownedBy = (listing: Listing, name: string): readonly Entry[] =>
  Option.getOrElse(Rec.get(listing.owned, name), (): readonly Entry[] => []);

/** Writes the files a workspace owns as cache key lines. */
const entriesIn = (listing: Listing, name: string): readonly string[] =>
  pipe(ownedBy(listing, name), Arr.map(entryOf));

/** Counts the source files a workspace owns. */
const sourcesIn = (listing: Listing, name: string): number =>
  pipe(
    ownedBy(listing, name),
    Arr.filter(([file]) => SOURCE_FILE.test(file)),
  ).length;

/** Lists the workspaces a directory depends on, sorted and relative to the root. */
const closureOf = Effect.fn("closureOf")(function* closureOf(root: string, name: string) {
  const files = yield* RepositoryFiles;
  const directories = yield* workspaceClosure(files.join(root, name));
  const names = pipe(
    directories,
    Arr.map((directory) => files.relative(root, directory)),
    Arr.filter(Str.isNonEmpty),
  );
  return Arr.sort(names, Order.String);
});

/** Reads a workspace's sources, digest, installed packages and dependencies. */
const memberIn =
  (listing: Listing) =>
  (name: string): Effect.Effect<Member, never, RepositoryFiles> =>
    Effect.gen(function* readMember() {
      const files = yield* RepositoryFiles;
      return {
        name,
        sources: sourcesIn(listing, name),
        digest: yield* hashed(entriesIn(listing, name)),
        installed: yield* installedPackages(listing.root, files.join(listing.root, name)),
        closure: yield* closureOf(listing.root, name),
      };
    });

/** Keeps the workspaces that are in a dependency closure. */
const reached =
  (members: readonly Member[]) =>
  (closure: readonly string[]): readonly Member[] =>
    pipe(
      members,
      Arr.filter(({ name }) => Arr.contains(closure, name)),
    );

/** Writes the installed packages and digests of workspaces as cache key lines. */
const linesOf = (found: readonly Member[]): readonly string[] => {
  const installed = pipe(
    found,
    Arr.flatMap((member) => member.installed),
    Arr.dedupe,
  );
  const digests = pipe(
    found,
    Arr.map(({ name, digest }) => entryOf([name, digest])),
  );
  return [...Arr.sort(installed, Order.String), ...digests];
};

/**
 * Hashes the inputs every unit depends on: root packages, shared configs and the workspaces the
 * root reaches.
 */
const sharedKey = Effect.fn("sharedKey")(function* sharedKey(
  listing: Listing,
  members: readonly Member[],
) {
  const installed = yield* installedPackages(listing.root, listing.root);
  const closure = yield* closureOf(listing.root, EMPTY);
  const config = pipe(
    ownedBy(listing, ROOT_UNIT),
    Arr.filter(([file]) => SHARED_CONFIG.test(file)),
    Arr.map(entryOf),
  );
  return yield* hashed([...installed, ...config, ...linesOf(reached(members)(closure))]);
});

/**
 * Lists the paths the root unit covers, keeping whole top-level directories unless they hold
 * workspaces.
 */
const rootPaths = (listing: Listing): readonly string[] =>
  pipe(
    ownedBy(listing, ROOT_UNIT),
    Arr.map(([file]) => file),
    Arr.map((file) => {
      const [top] = Str.split(file, SEPARATOR);
      const holdsMembers = pipe(
        listing.names,
        Arr.some((name) => Str.startsWith(`${top}${SEPARATOR}`)(name)),
      );
      if (holdsMembers) {
        return file;
      }
      return top;
    }),
    Arr.dedupe,
  );

/** Builds the unit for files outside every workspace. */
const rootUnit = Effect.fn("rootUnit")(function* rootUnit(listing: Listing, shared: string) {
  const key = yield* hashed([shared, ROOT_UNIT, ...entriesIn(listing, ROOT_UNIT)]);
  return {
    name: ROOT_UNIT,
    paths: rootPaths(listing),
    key,
    sources: sourcesIn(listing, ROOT_UNIT),
  } satisfies Unit;
});

/** Builds the unit for one workspace, keyed by the shared key and the workspaces it reaches. */
const memberUnit =
  (shared: string, members: readonly Member[]) =>
  (member: Member): Effect.Effect<Unit, never, RepositoryFiles> =>
    hashed([shared, member.name, ...linesOf(reached(members)(member.closure))]).pipe(
      Effect.map((key) => ({
        name: member.name,
        paths: [member.name],
        key,
        sources: member.sources,
      })),
    );

/**
 * Splits a repository into units whose cache keys change only when their inputs change, so only
 * changed parts are checked.
 */
export const unitsOf = Effect.fn("unitsOf")(function* unitsOf(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const names = yield* workspaceDirectories(root);
  const entries = yield* Effect.forEach(listed, (file) => digested(root, file), {
    concurrency: READ_CONCURRENCY,
  });
  const owned = Arr.groupBy(entries, ([file]) => memberOf(names)(file));
  const listing: Listing = { root, names, owned };
  const members = yield* Effect.forEach(names, memberIn(listing), {
    concurrency: READ_CONCURRENCY,
  });
  const shared = yield* sharedKey(listing, members);
  const units = yield* Effect.forEach(members, memberUnit(shared, members), { concurrency: 1 });
  return [yield* rootUnit(listing, shared), ...units];
});
