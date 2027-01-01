import { packageNameOf } from "@r_masseater/msch-workspace/package-name";
import { isInside } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Predicate, String as Str, pipe } from "effect";

import { specifiersIn } from "#/bundled-imports/index.ts";
import { writtenScripts } from "#/literal-strings/index.ts";

/** @hime5 msch.written-imports.root-directory */
const ROOT_DIRECTORY = ".";

/** @hime5 msch.written-imports.written-import */
export interface WrittenImport {
  readonly file: string;
  readonly source: string;
  readonly name: string;
  readonly start: number;
}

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
  const scripts = yield* writtenScripts(root, ownedBy(directories, directory), Str.includes(name));
  return pipe(
    scripts,
    Arr.flatMap(({ file, source, program }) =>
      pipe(
        specifiersIn(program),
        Arr.filter(({ text }) => packageNameOf(text) === name),
        Arr.map(({ start }): WrittenImport => ({ file, source, name, start })),
      ),
    ),
  );
});
