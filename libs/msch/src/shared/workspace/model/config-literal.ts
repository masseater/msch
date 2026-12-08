import { Array as Arr, Match, Option, Predicate, Record as Rec, Schema, pipe } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

/** A value written literally in a config, which can be read without running the file. */
export type Literal = string | number | boolean | null | readonly Literal[] | LiteralObject;

/** An object written literally in a config. */
export interface LiteralObject {
  readonly [key: string]: Literal;
}

/**
 * Syntax that wraps an expression without changing its value, such as a type assertion.
 * @hime5 msch.config-literal.wrappers
 */
const WRAPPERS = ["TSAsExpression", "TSSatisfiesExpression", "ParenthesizedExpression"] as const;

/** Shape of a property key, written as a name or a string. */
export const KeySchema = Schema.Union([
  Schema.Struct({ type: Schema.Literal("Identifier"), name: Schema.String }),
  Schema.Struct({ type: Schema.Literal("Literal"), value: Schema.String }),
]);

/** Shape of the text part of a template literal. */
const Quasi = Schema.Struct({ value: Schema.Struct({ cooked: Schema.String }) });

/** Shape of a plain object property. */
const PropertyNode = Schema.Struct({
  type: Schema.Literal("Property"),
  computed: Schema.Literal(false),
  key: KeySchema,
  value: Schema.Unknown,
});

/** Shape of an expression wrapped in an assertion or parentheses. */
const WrappedNode = Schema.Struct({ type: Schema.Literals(WRAPPERS), expression: Schema.Unknown });

/** Shape of the syntax nodes that can hold literal values. */
const ValueNode = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("Literal"),
    value: Schema.Union([Schema.String, Schema.Finite, Schema.Boolean, Schema.Null]),
  }),
  Schema.Struct({
    type: Schema.Literal("TemplateLiteral"),
    expressions: Schema.Tuple([]),
    quasis: Schema.Array(Quasi),
  }),
  Schema.Struct({
    type: Schema.Literal("ArrayExpression"),
    elements: Schema.Array(Schema.Unknown),
  }),
  Schema.Struct({
    type: Schema.Literal("ObjectExpression"),
    properties: Schema.Array(PropertyNode),
  }),
]);

/** Recognizes a wrapped expression. */
const decodeWrapped = Schema.decodeUnknownOption(WrappedNode);

/** Recognizes a syntax node that can hold a literal value. */
const decodeValue = Schema.decodeUnknownOption(ValueNode);

/** Recognizes an object property. */
const decodeProperty = Schema.decodeUnknownOption(
  Schema.Struct({ type: Schema.Literal("Property"), key: KeySchema, value: Schema.Unknown }),
);

/** Recognizes an object literal. */
const decodeObject = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal("ObjectExpression"),
    properties: Schema.Array(Schema.Unknown),
  }),
);

/** Reads the name of a property key. */
export const keyName = (key: typeof KeySchema.Type): string =>
  Match.value(key).pipe(
    Match.discriminatorsExhaustive("type")({
      Identifier: (identifier) => identifier.name,
      Literal: (literal) => literal.value,
    }),
  );

/** Reads the literal value of a syntax node, if it is written literally. */
export const literalOf = (node: unknown): Option.Option<Literal> => {
  const wrapped = decodeWrapped(node);
  if (Option.isSome(wrapped)) {
    return literalOf(wrapped.value.expression);
  }
  return pipe(
    decodeValue(node),
    Option.flatMap((value) =>
      Match.value(value).pipe(
        Match.discriminatorsExhaustive("type")({
          Literal: (scalar): Option.Option<Literal> => Option.some(scalar.value),
          TemplateLiteral: (template): Option.Option<Literal> =>
            Option.some(
              pipe(
                template.quasis,
                Arr.map((quasi) => quasi.value.cooked),
                Arr.join(""),
              ),
            ),
          ArrayExpression: (array): Option.Option<Literal> =>
            pipe(array.elements, Arr.map(literalOf), Option.all),
          ObjectExpression: (object): Option.Option<Literal> =>
            pipe(
              object.properties,
              Arr.map((property) =>
                pipe(
                  literalOf(property.value),
                  Option.map((literal) => [keyName(property.key), literal] as const),
                ),
              ),
              Option.all,
              Option.map(Rec.fromEntries),
            ),
        }),
      ),
    ),
  );
};

/** Finds the value of a named property in an object literal. */
export const propertyValue =
  (name: string) =>
  (object: unknown): Option.Option<unknown> =>
    pipe(
      decodeObject(object),
      Option.flatMap(({ properties }) =>
        pipe(
          properties,
          Arr.findFirst((property) =>
            pipe(
              decodeProperty(property),
              Option.filter(({ key }) => keyName(key) === name),
              Option.map(({ value }) => value),
            ),
          ),
        ),
      ),
    );

/** Lists the child nodes of a syntax node. */
export const childrenOf = (node: unknown): readonly unknown[] => {
  if (Arr.isArray(node)) {
    return node;
  }
  if (Predicate.isReadonlyObject(node)) {
    return Rec.values(node);
  }
  return [];
};

/** Finds the values of every property with a name, at any depth. */
export const keyValues =
  (name: string) =>
  (node: unknown): readonly unknown[] => [
    ...Option.toArray(propertyValue(name)(node)),
    ...pipe(childrenOf(node), Arr.flatMap(keyValues(name))),
  ];

/** Finds the values at a two-level property path, at any depth. */
export const nestedValues =
  (path: readonly [string, string]) =>
  (node: unknown): readonly unknown[] => {
    const [outer, inner] = path;
    const own = pipe(
      Option.some(node),
      Option.flatMap(propertyValue(outer)),
      Option.flatMap(propertyValue(inner)),
      Option.toArray,
    );
    return [...own, ...pipe(childrenOf(node), Arr.flatMap(nestedValues(path)))];
  };

/** Shape of a string literal or a template literal without substitutions. */
const StringNode = Schema.Union([
  Schema.Struct({
    type: Schema.Literal<ESTree.StringLiteral["type"]>("Literal"),
    value: Schema.String,
    start: Schema.Finite,
  }),
  Schema.Struct({
    type: Schema.Literal<ESTree.TemplateElement["type"]>("TemplateElement"),
    value: Schema.Struct({ cooked: Schema.String }),
    start: Schema.Finite,
  }),
]);

/** Recognizes a string written in the source. */
const decodeStringNode = Schema.decodeUnknownOption(StringNode);

/** A string written in the source, with where it starts. */
export interface FoundString {
  readonly text: string;
  readonly start: number;
}

/** Reads the text of a string node. */
const textOf = (node: typeof StringNode.Type): string => {
  if (node.type === "Literal") {
    return node.value;
  }
  return node.value.cooked;
};

/** Collects every string written under a syntax node. */
export const stringsIn = (node: unknown): readonly FoundString[] => {
  const own = pipe(
    decodeStringNode(node),
    Option.map((found) => ({ text: textOf(found), start: found.start })),
    Option.toArray,
  );
  return [...own, ...pipe(childrenOf(node), Arr.flatMap(stringsIn))];
};
