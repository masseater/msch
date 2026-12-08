import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";

/** @hime5 msch.mod-directories.hooks-file Hooks config of a plugin, which lists its mods. */
const HOOKS_FILE = "hooks/hooks.json";

const Modules = Schema.String.pipe(Schema.Array, Schema.optional);

const HooksFile = Schema.fromJsonString(Schema.Struct({ modules: Modules }));

const decodeHooks = Schema.decodeUnknownOption(HooksFile);

/** @hime5 msch.mod-directories.parent A mod's directory is the parent of its module file. */
const PARENT = 1;

const directoryOf = (module: string): string => {
  const parts = pipe(
    Str.split(`hooks/${module}`, "/"),
    Arr.filter((part) => part !== "" && part !== "."),
  );
  return `${Arr.join(Arr.dropRight(parts, PARENT), "/")}/`;
};

/** @internal */
export const modDirectoriesOf = (hooks: string): readonly string[] =>
  pipe(
    decodeHooks(hooks),
    Option.flatMap(({ modules }) => Option.fromNullishOr(modules)),
    Option.getOrElse((): readonly string[] => []),
    Arr.map(directoryOf),
    Arr.dedupe,
  );

/** @internal */
export const modDirectories = Effect.fn("modDirectories")(function* modDirectories(
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const hooks = yield* files.readFile(files.join(directory, HOOKS_FILE));
  return Option.match(hooks, { onNone: (): readonly string[] => [], onSome: modDirectoriesOf });
});
