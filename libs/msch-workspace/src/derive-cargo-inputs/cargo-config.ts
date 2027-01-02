import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Console, Effect, Option, Predicate, Schema, pipe } from "effect";

import { readStaticToml } from "#/toml-entries/index.ts";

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

const includesOf = (text: string): Option.Option<readonly string[]> =>
  pipe(
    readStaticToml(text),
    Option.flatMap(decodeConfig),
    Option.map(({ include = [] }) => pipe(Arr.ensure(include), Arr.map(pathOf))),
  );

const reportedIncludes = (text: string): Effect.Effect<readonly string[]> =>
  Option.match(includesOf(text), {
    onNone: () =>
      Console.error(
        `msch: ${CONFIG_FILE} is not a Cargo configuration, so its include is not read.`,
      ).pipe(Effect.as([])),
    onSome: Effect.succeed,
  });

export const unwrittenIncludes = Effect.fn(function* unwrittenIncludes(root: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, CONFIG_FILE);
  const text = yield* files.readFile(file);
  const directory = files.dirname(file);
  const includes = yield* Option.match(text, {
    onNone: (): Effect.Effect<readonly string[]> => Effect.succeed([]),
    onSome: reportedIncludes,
  });
  return yield* pipe(
    includes,
    Effect.filter((include) =>
      Effect.map(files.exists(files.resolve(directory, include)), (found) => !found),
    ),
  );
});
