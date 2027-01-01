import { SCRIPT_EXTENSIONS } from "@r_masseater/glossary";
import { JSX_MODULE_EXTENSIONS } from "@r_masseater/msch-vocabulary";
import { packageNameOf } from "@r_masseater/msch-workspace/package-name";
import { hasExtension, includesAny, isInside } from "@r_masseater/quinvaro";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, pipe } from "effect";

import { specifiersIn } from "#/bundled-imports/index.ts";
import { scriptOf } from "#/literal-strings/index.ts";

/** @hime5 msch.written-imports.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.written-imports.root-directory */
const ROOT_DIRECTORY = ".";

const isScript = hasExtension(new Set([...SCRIPT_EXTENSIONS, ...JSX_MODULE_EXTENSIONS]));

/** @hime5 msch.written-imports.written-import */
export interface WrittenImport {
  readonly file: string;
  readonly source: string;
  readonly name: string;
  readonly start: number;
}

const importsIn = Effect.fn(function* importsIn(file: string, names: readonly string[]) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(file);
  const source = pipe(text, Option.filter(includesAny(names)));
  if (Option.isNone(source)) {
    return [];
  }
  const script = yield* scriptOf(file, source.value);
  return pipe(
    Option.toArray(script),
    Arr.flatMap(({ program }) => specifiersIn(program)),
    Arr.map(({ text: specifier, start }): WrittenImport => ({
      file,
      source: source.value,
      name: packageNameOf(specifier),
      start,
    })),
    Arr.filter(({ name }) => Arr.contains(names, name)),
  );
});

const ownedBy = (
  directories: readonly string[],
  directory: string,
): ((file: string) => boolean) => {
  if (directory !== ROOT_DIRECTORY) {
    return isInside(directory);
  }
  const inWorkspace = pipe(directories, Arr.map(isInside));
  return Predicate.not((file: string) =>
    pipe(
      inWorkspace,
      Arr.some((isIn) => isIn(file)),
    ),
  );
};

/** @hime5 msch.written-imports.peer-place */
interface PeerPlace {
  readonly root: string;
  readonly directories: readonly string[];
  readonly directory: string;
}

/** @internal */
export const importsOf = Effect.fn(function* importsOf(
  { root, directories, directory }: PeerPlace,
  name: string,
) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const isOwned = ownedBy(directories, directory);
  const scripts = pipe(
    listed,
    Arr.filter((file) => isScript(file) && isOwned(file)),
  );
  const found = yield* Effect.forEach(
    scripts,
    (file) => importsIn(files.join(root, file), [name]),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.flatten(found);
});
