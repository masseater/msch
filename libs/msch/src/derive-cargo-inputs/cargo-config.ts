import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, Schema, pipe } from "effect";
import { getStaticTOMLValue, parseTOML } from "toml-eslint-parser";

/** @hime5 msch.cargo-config.file */
export const CONFIG_FILE = ".cargo/config.toml";

/** @hime5 msch.cargo-config.include-entry */
const IncludeEntry = Schema.Union([Schema.String, Schema.Struct({ path: Schema.String })]);

/** @hime5 msch.cargo-config.includes */
const Includes = Schema.Union([IncludeEntry, Schema.Array(IncludeEntry)]);

/** @hime5 msch.cargo-config.config */
const CargoConfig = Schema.Struct({ include: Schema.optional(Includes) });

const decodeConfig = Schema.decodeUnknownOption(CargoConfig);

type Include = typeof IncludeEntry.Type;

const pathOf = (entry: Include): string => {
  if (Predicate.isString(entry)) {
    return entry;
  }
  return entry.path;
};

const includesOf = (text: string): readonly string[] =>
  pipe(
    Option.liftThrowable(() => getStaticTOMLValue(parseTOML(text)))(),
    Option.flatMap(decodeConfig),
    Option.flatMap((config) => Option.fromUndefinedOr(config.include)),
    Option.map((include) => pipe(Arr.ensure(include), Arr.map(pathOf))),
    Option.getOrElse((): readonly string[] => []),
  );

export const unwrittenIncludes = Effect.fn(function* unwrittenIncludes(root: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, CONFIG_FILE);
  const text = yield* files.readFile(file);
  const directory = files.dirname(file);
  return yield* Effect.filter(
    pipe(
      text,
      Option.map(includesOf),
      Option.getOrElse((): readonly string[] => []),
    ),
    (include) => Effect.map(files.exists(files.resolve(directory, include)), (found) => !found),
  );
});
