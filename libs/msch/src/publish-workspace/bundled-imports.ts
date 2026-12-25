import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { baseName, includesAny, isInside } from "@r_masseater/quinvaro";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, pipe } from "effect";

import { scriptOf } from "#/literal-strings.ts";
import { packageNameOf } from "#/package-name.ts";
import { childrenOf, keyValues, stringsIn } from "#/workspace/index.ts";

import { ROOT } from "./release-package.ts";
import { isShipped } from "./shipped-files.ts";

/** @hime5 msch.bundled-imports.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.bundled-imports.config-file */
const CONFIG_FILE = "vite.config.ts";

/** @hime5 msch.bundled-imports.always-bundle */
const ALWAYS_BUNDLE = "alwaysBundle";

const textsIn = (node: unknown): readonly string[] =>
  pipe(
    stringsIn(node),
    Arr.map(({ text }) => text),
  );

const specifiersIn = (node: unknown): readonly string[] => {
  const own = pipe(
    Option.liftPredicate(node, Predicate.hasProperty("source")),
    Option.map(({ source }) => textsIn(source)),
    Option.getOrElse((): readonly string[] => []),
  );
  return [...own, ...pipe(childrenOf(node), Arr.flatMap(specifiersIn))];
};

const takenBy =
  (file: string) =>
  (program: unknown): readonly string[] => {
    if (baseName(file) === CONFIG_FILE) {
      return pipe(keyValues(ALWAYS_BUNDLE)(program), Arr.flatMap(textsIn));
    }
    return specifiersIn(program);
  };

const importedIn = Effect.fn(function* importedIn(file: string, names: readonly string[]) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(ROOT, file));
  const naming = pipe(text, Option.filter(includesAny(names)));
  if (Option.isNone(naming)) {
    return [];
  }
  const script = yield* scriptOf(file, naming.value);
  return pipe(
    Option.toArray(script),
    Arr.flatMap(({ program }) => takenBy(file)(program)),
    Arr.map(packageNameOf),
    Arr.filter((name) => Arr.contains(names, name)),
  );
});

/** @internal */
export const importedNames = Effect.fn(function* importedNames(
  listed: readonly string[],
  directory: string,
  names: readonly string[],
) {
  if (Arr.isReadonlyArrayEmpty(names)) {
    return [];
  }
  const isOwn = isInside(directory);
  const sources = pipe(
    listed,
    Arr.filter((file) => isOwn(file) && isShipped(file) && baseName(file) !== PACKAGE_JSON_FILE),
  );
  const found = yield* Effect.forEach(sources, (file) => importedIn(file, names), {
    concurrency: READ_CONCURRENCY,
  });
  return pipe(found, Arr.flatten, Arr.dedupe);
});
