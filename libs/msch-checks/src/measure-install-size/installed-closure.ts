import {
  DEPENDENCY_SECTION,
  NODE_MODULES_DIRECTORY,
  PACKAGE_JSON_FILE,
} from "@r_masseater/glossary";
import { namesIn, optionalPeerNames } from "@r_masseater/pnpm-files";
import { installedPackageJson } from "@r_masseater/pnpm-files/node";
import { decodePackageJson } from "@r_masseater/pnpm-files/npm";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, HashSet, Number as Num, Option, String as Str, pipe } from "effect";

type PackageJson = Parameters<typeof optionalPeerNames>[0];

/** @hime5 msch.installed-closure.empty */
const EMPTY = 0;

/** @hime5 msch.installed-closure.pending */
type Pending = readonly (readonly [string, string])[];

/** @hime5 msch.installed-closure.collect */
interface Collect {
  readonly pending: Pending;
  readonly seen: HashSet.HashSet<string>;
}

const installedNames = (manifest: PackageJson): readonly string[] => [
  ...namesIn(manifest, [DEPENDENCY_SECTION.dependencies, DEPENDENCY_SECTION.optionalDependencies]),
  ...pipe(
    namesIn(manifest, [DEPENDENCY_SECTION.peerDependencies]),
    Arr.difference(optionalPeerNames(manifest)),
  ),
];

const childrenOf = Effect.fn(function* childrenOf(directory: string) {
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

const resolveFrom = (
  from: string,
  name: string,
): Effect.Effect<Option.Option<string>, never, RepositoryFiles> =>
  Effect.gen(function* resolvePackage() {
    const files = yield* RepositoryFiles;
    const found = installedPackageJson(name, from);
    if (Option.isNone(found)) {
      return Option.none<string>();
    }
    const real = yield* files.realPath(files.dirname(found.value));
    return Option.some(real);
  });

const unseen = (
  from: string,
  name: string,
  seen: HashSet.HashSet<string>,
): Effect.Effect<Option.Option<string>, never, RepositoryFiles> =>
  resolveFrom(from, name).pipe(
    Effect.map(Option.filter((directory) => !HashSet.has(seen, directory))),
  );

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

const directorySize = (directory: string): Effect.Effect<number, never, RepositoryFiles> =>
  Effect.gen(function* sizeOfDirectory() {
    const files = yield* RepositoryFiles;
    const names = yield* files.readDirectory(directory);
    const entries = pipe(
      names,
      Arr.filter((name) => name !== NODE_MODULES_DIRECTORY),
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

/** @hime5 msch.installed-closure.closure-root */
export interface ClosureRoot {
  readonly provided: HashSet.HashSet<string>;
  readonly from: string;
  readonly name: string;
}

export const installedClosure = ({
  provided,
  from,
  name,
}: ClosureRoot): Effect.Effect<HashSet.HashSet<string>, never, RepositoryFiles> =>
  closureOf(provided, { pending: [[from, name]], seen: HashSet.empty() });

export const installedSize = (directory: string): Effect.Effect<number, never, RepositoryFiles> => {
  if (Str.includes(`/${NODE_MODULES_DIRECTORY}/`)(directory)) {
    return directorySize(directory);
  }
  return Effect.succeed(EMPTY);
};
