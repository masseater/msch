import { isDeepStrictEqual } from "node:util";

import { VITE_CONFIG_FILE } from "@r_masseater/glossary";
import {
  decodeLocatedProperty as decodeProperty,
  decodeObjectExpression as decodeObject,
  childrenOf,
  keyName,
  literalOf,
} from "@r_masseater/msch-workspace/workspace";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";
import { parse } from "vite-plus";

/** @hime5 msch.config-values.config-function */
const CONFIG_FUNCTION = "defineConfig";

/** @hime5 msch.config-values.path-separator */
const PATH_SEPARATOR = ".";

/** @hime5 msch.config-values.config-call */
const ConfigCall = Schema.Struct({
  type: Schema.Literal("CallExpression"),
  callee: Schema.Struct({
    type: Schema.Literal("Identifier"),
    name: Schema.Literal(CONFIG_FUNCTION),
  }),
  arguments: Schema.Array(Schema.Unknown),
});

const decodeCall = Schema.decodeUnknownOption(ConfigCall);

/** @hime5 msch.config-values.config-value */
interface ConfigValue {
  readonly path: string;
  readonly value: unknown;
  readonly start: number;
}

const configArgument = (node: unknown): Option.Option<unknown> => {
  const call = decodeCall(node);
  if (Option.isSome(call)) {
    return Arr.head(call.value.arguments);
  }
  return pipe(childrenOf(node), Arr.findFirst(configArgument));
};

const leafValue = (node: unknown): Option.Option<unknown> =>
  pipe(
    Option.liftPredicate(node, (found) => Option.isNone(decodeObject(found))),
    Option.flatMap(literalOf),
  );

const valuesIn = (node: unknown, prefix: readonly string[]): readonly ConfigValue[] =>
  pipe(
    decodeObject(node),
    Option.map(({ properties }) => properties),
    Option.getOrElse((): readonly unknown[] => []),
    Arr.flatMap((property) =>
      pipe(
        decodeProperty(property),
        Option.toArray,
        Arr.flatMap(({ key, value, start }): readonly ConfigValue[] => {
          const path = [...prefix, keyName(key)];
          return pipe(
            leafValue(value),
            Option.map((leaf) => [{ path: Arr.join(path, PATH_SEPARATOR), value: leaf, start }]),
            Option.getOrElse(() => valuesIn(value, path)),
          );
        }),
      ),
    ),
  );

const configValuesIn = (program: unknown): readonly ConfigValue[] =>
  pipe(
    configArgument(program),
    Option.map((argument) => valuesIn(argument, [])),
    Option.getOrElse((): readonly ConfigValue[] => []),
  );

/** @hime5 msch.same-values.placed-value */
export interface PlacedValue {
  readonly file: string;
  readonly source: string;
  readonly value: ConfigValue;
}

export const configValuesOf = Effect.fn(function* configValuesOf(checkout: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(checkout, VITE_CONFIG_FILE);
  const text = yield* files.readFile(file);
  if (Option.isNone(text)) {
    return [];
  }
  const parsed = yield* Effect.promise(() => parse(file, text.value, { lang: "ts" }));
  return pipe(
    configValuesIn(parsed.program),
    Arr.map((value): PlacedValue => ({ file, source: text.value, value })),
  );
});

/** @internal */
export const sameValue = (values: readonly unknown[]): boolean =>
  pipe(
    Arr.head(values),
    Option.exists((first) =>
      pipe(
        values,
        Arr.every((value) => isDeepStrictEqual(value, first)),
      ),
    ),
  );
