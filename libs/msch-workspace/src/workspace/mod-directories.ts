import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";

/** @hime5 msch.mod-directories.hooks-file */
const HOOKS_FILE = "hooks/hooks.json";

/** @hime5 msch.mod-directories.modules */
const Modules = Schema.String.pipe(Schema.Array, Schema.optional);

/** @hime5 msch.mod-directories.hooks-file-schema */
const HooksFile = Schema.fromJsonString(Schema.Struct({ modules: Modules }));

const decodeHooks = Schema.decodeUnknownOption(HooksFile);

/** @hime5 msch.mod-directories.parent */
const PARENT = 1;

/** @hime5 msch.mod-directories.rules */
const MOD_RULES = { "msch-lint/get-or-insert": "off" } as const;

export const modRules = (): typeof MOD_RULES => MOD_RULES;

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
export const modDirectories = Effect.fn(function* modDirectories(directory: string) {
  const files = yield* RepositoryFiles;
  const hooks = yield* files.readFile(files.join(directory, HOOKS_FILE));
  return Option.match(hooks, { onNone: (): readonly string[] => [], onSome: modDirectoriesOf });
});
