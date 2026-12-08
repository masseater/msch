import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";

/**
 * Hooks config of a plugin, which lists its mods.
 * @hime5 msch.mod-directories.hooks-file
 */
const HOOKS_FILE = "hooks/hooks.json";

/** Shape of the list of mod modules in a hooks config. */
const Modules = Schema.String.pipe(Schema.Array, Schema.optional);

/** Shape of a hooks config, read only for its mod modules. */
const HooksFile = Schema.fromJsonString(Schema.Struct({ modules: Modules }));

/** Reads the mod modules of a hooks config. */
const decodeHooks = Schema.decodeUnknownOption(HooksFile);

/**
 * A mod's directory is the parent of its module file.
 * @hime5 msch.mod-directories.parent
 */
const PARENT = 1;

/** Finds the directory of a mod from its module path. */
const directoryOf = (module: string): string => {
  const parts = pipe(
    Str.split(`hooks/${module}`, "/"),
    Arr.filter((part) => part !== "" && part !== "."),
  );
  return `${Arr.join(Arr.dropRight(parts, PARENT), "/")}/`;
};

/**
 * Lists the directories of the mods a hooks config names.
 * @internal
 */
export const modDirectoriesOf = (hooks: string): readonly string[] =>
  pipe(
    decodeHooks(hooks),
    Option.flatMap(({ modules }) => Option.fromNullishOr(modules)),
    Option.getOrElse((): readonly string[] => []),
    Arr.map(directoryOf),
    Arr.dedupe,
  );

/**
 * Lists the mod directories of a plugin, which are tested and bundled on their own.
 * @internal
 */
export const modDirectories = Effect.fn("modDirectories")(function* modDirectories(
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const hooks = yield* files.readFile(files.join(directory, HOOKS_FILE));
  return Option.match(hooks, { onNone: (): readonly string[] => [], onSome: modDirectoriesOf });
});
