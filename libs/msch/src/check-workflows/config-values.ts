import { isDeepStrictEqual } from "node:util";

import { Array as Arr, Option, Schema, pipe } from "effect";

import { KeySchema, childrenOf, keyName, literalOf } from "#/workspace/index.ts";

/** @hime5 msch.config-values.config-function */
const CONFIG_FUNCTION = "repositoryConfig";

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

/** @hime5 msch.config-values.object-node */
const ObjectNode = Schema.Struct({
  type: Schema.Literal("ObjectExpression"),
  properties: Schema.Array(Schema.Unknown),
});

/** @hime5 msch.config-values.property-node */
const PropertyNode = Schema.Struct({
  type: Schema.Literal("Property"),
  computed: Schema.Literal(false),
  key: KeySchema,
  value: Schema.Unknown,
  start: Schema.Finite,
});

const decodeCall = Schema.decodeUnknownOption(ConfigCall);

const decodeObject = Schema.decodeUnknownOption(ObjectNode);

const decodeProperty = Schema.decodeUnknownOption(PropertyNode);

/**
 * @hime5 msch.config-values.config-value
 * @internal
 */
export interface ConfigValue {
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

/** @internal */
export const configValuesIn = (program: unknown): readonly ConfigValue[] =>
  pipe(
    configArgument(program),
    Option.map((argument) => valuesIn(argument, [])),
    Option.getOrElse((): readonly ConfigValue[] => []),
  );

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
