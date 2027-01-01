import { PACKAGE_JSON_FILE, VITE_CONFIG_FILE } from "@r_masseater/glossary";
import { packageNameOf } from "@r_masseater/msch-workspace/package-name";
import { isShipped } from "@r_masseater/msch-workspace/shipped-files";
import { childrenOf, keyValues, stringsIn } from "@r_masseater/msch-workspace/workspace";
import { baseName, includesAny, isInside } from "@r_masseater/quinvaro";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, pipe } from "effect";

import { scriptOf } from "#/literal-strings/index.ts";

/** @hime5 msch.bundled-imports.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.bundled-imports.always-bundle */
const ALWAYS_BUNDLE = "alwaysBundle";

const textsIn = (node: unknown): readonly string[] =>
  pipe(
    stringsIn(node),
    Arr.map(({ text }) => text),
  );

type LocatedSpecifier = ReturnType<typeof stringsIn>[number];

/** @internal */
export const specifiersIn = (node: unknown): readonly LocatedSpecifier[] => {
  const own = pipe(
    Option.liftPredicate(node, Predicate.hasProperty("source")),
    Option.map(({ source }) => stringsIn(source)),
    Option.getOrElse((): readonly LocatedSpecifier[] => []),
  );
  return [...own, ...pipe(childrenOf(node), Arr.flatMap(specifiersIn))];
};

const takenBy =
  (file: string) =>
  (program: unknown): readonly string[] => {
    if (baseName(file) === VITE_CONFIG_FILE) {
      return pipe(keyValues(ALWAYS_BUNDLE)(program), Arr.flatMap(textsIn));
    }
    return pipe(
      specifiersIn(program),
      Arr.map(({ text }) => text),
    );
  };

const importedIn = Effect.fn(function* importedIn(path: string, names: readonly string[]) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(path);
  const naming = pipe(text, Option.filter(includesAny(names)));
  if (Option.isNone(naming)) {
    return [];
  }
  const script = yield* scriptOf(path, naming.value);
  return pipe(
    Option.toArray(script),
    Arr.flatMap(({ program }) => takenBy(path)(program)),
    Arr.map(packageNameOf),
    Arr.filter((name) => Arr.contains(names, name)),
  );
});

/** @hime5 msch.bundled-imports.package-files */
interface PackageFiles {
  readonly root: string;
  readonly listed: readonly string[];
  readonly directory: string;
}

export const importedNames = Effect.fn(function* importedNames(
  { root, listed, directory }: PackageFiles,
  names: readonly string[],
) {
  const files = yield* RepositoryFiles;
  if (Arr.isReadonlyArrayEmpty(names)) {
    return [];
  }
  const isOwn = isInside(directory);
  const sources = pipe(
    listed,
    Arr.filter((file) => isOwn(file) && isShipped(file) && baseName(file) !== PACKAGE_JSON_FILE),
  );
  const found = yield* Effect.forEach(
    sources,
    (file) => importedIn(files.join(root, file), names),
    {
      concurrency: READ_CONCURRENCY,
    },
  );
  return pipe(found, Arr.flatten, Arr.dedupe);
});
