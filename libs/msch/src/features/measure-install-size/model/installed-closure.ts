import { PACKAGE_JSON_FILE, namesIn, optionalPeerNames } from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { NODE_MODULES, RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, HashSet, Number as Num, Option, String as Str, pipe } from "effect";

/**
 * Size counted for a package outside node_modules or an entry that cannot be read.
 * @hime5 msch.installed-closure.empty
 */
const EMPTY = 0;

/** Queue of packages still to resolve, each paired with the directory it is resolved from. */
type Pending = readonly (readonly [string, string])[];

/**
 * Progress of the walk over installed packages: what is still queued and which directories were
 * already counted.
 */
interface Collect {
  readonly pending: Pending;
  readonly seen: HashSet.HashSet<string>;
}

/** Lists the packages a manifest makes the package manager install, leaving out optional peers. */
const installedNames = (manifest: PackageJson): readonly string[] => [
  ...namesIn(manifest, ["dependencies", "optionalDependencies"]),
  ...pipe(namesIn(manifest, ["peerDependencies"]), Arr.difference(optionalPeerNames(manifest))),
];

/**
 * Reads a package's manifest and queues the packages it installs, resolved from its own directory.
 */
const childrenOf = Effect.fn("childrenOf")(function* childrenOf(directory: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(directory, PACKAGE_JSON_FILE));
  return pipe(
    text,
    Option.flatMap(decodePackageJson),
    Option.map(installedNames),
    Option.getOrElse((): readonly string[] => []),
    Arr.map((child) => [directory, child] as const),
  );
});

/**
 * Finds where a package is installed by walking up node_modules directories as Node does, following
 * symlinks to the real path.
 */
const resolveFrom = (
  from: string,
  name: string,
): Effect.Effect<Option.Option<string>, never, RepositoryFiles> =>
  Effect.gen(function* resolvePackage() {
    const files = yield* RepositoryFiles;
    const candidate = files.join(from, NODE_MODULES, name);
    const found = yield* files.exists(files.join(candidate, PACKAGE_JSON_FILE));
    if (found) {
      const real = yield* files.realPath(candidate);
      return Option.some(real);
    }
    const parent = files.dirname(from);
    if (parent === from) {
      return Option.none<string>();
    }
    return yield* resolveFrom(parent, name);
  });

/**
 * Resolves a package and drops it when its directory was already counted, so shared dependencies
 * are counted once.
 */
const unseen = (
  from: string,
  name: string,
  seen: HashSet.HashSet<string>,
): Effect.Effect<Option.Option<string>, never, RepositoryFiles> =>
  resolveFrom(from, name).pipe(
    Effect.map(Option.filter((directory) => !HashSet.has(seen, directory))),
  );

/**
 * Walks the queue until every reachable installed package is collected, skipping packages the
 * consumer already provides.
 */
const closureOf = (
  provided: HashSet.HashSet<string>,
  collect: Collect,
): Effect.Effect<HashSet.HashSet<string>, never, RepositoryFiles> =>
  Arr.match(collect.pending, {
    onEmpty: () => Effect.succeed(collect.seen),
    onNonEmpty: ([[from, name], ...rest]) => {
      if (HashSet.has(provided, name)) {
        return closureOf(provided, { ...collect, pending: rest });
      }
      return unseen(from, name, collect.seen).pipe(
        Effect.flatMap((resolved) => {
          if (Option.isNone(resolved)) {
            return closureOf(provided, { ...collect, pending: rest });
          }
          return childrenOf(resolved.value).pipe(
            Effect.flatMap((children) =>
              closureOf(provided, {
                pending: [...rest, ...children],
                seen: HashSet.add(collect.seen, resolved.value),
              }),
            ),
          );
        }),
      );
    },
  });

/**
 * Adds up the bytes of every file under a package directory, without descending into its nested
 * node_modules.
 */
const directorySize = (directory: string): Effect.Effect<number, never, RepositoryFiles> =>
  Effect.gen(function* sizeOfDirectory() {
    const files = yield* RepositoryFiles;
    const names = yield* files.readDirectory(directory);
    const entries = pipe(
      names,
      Arr.filter((name) => name !== NODE_MODULES),
      Arr.map((name) => files.join(directory, name)),
    );
    const sizes = yield* Effect.forEach(
      entries,
      (entry) =>
        files.isDirectory(entry).pipe(
          Effect.flatMap((kind) => {
            if (Option.isNone(kind)) {
              return Effect.succeed(EMPTY);
            }
            if (kind.value) {
              return directorySize(entry);
            }
            return files.fileSize(entry);
          }),
        ),
      { concurrency: 1 },
    );
    return Num.sumAll(sizes);
  });

/**
 * Starting point of a dependency walk: the package, where it is resolved from, and the names to
 * treat as already present.
 */
export interface ClosureRoot {
  readonly provided: HashSet.HashSet<string>;
  readonly from: string;
  readonly name: string;
}

/** Collects the directories of every package that installing a dependency brings in. */
export const installedClosure = ({
  provided,
  from,
  name,
}: ClosureRoot): Effect.Effect<HashSet.HashSet<string>, never, RepositoryFiles> =>
  closureOf(provided, { pending: [[from, name]], seen: HashSet.empty() });

/**
 * Measures the disk footprint of an installed package, treating anything outside node_modules, such
 * as a linked workspace, as free.
 */
export const installedSize = (directory: string): Effect.Effect<number, never, RepositoryFiles> => {
  if (Str.includes(`/${NODE_MODULES}/`)(directory)) {
    return directorySize(directory);
  }
  return Effect.succeed(EMPTY);
};
