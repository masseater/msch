import { TS_WRAPPER_TYPES } from "@r_masseater/msch-vocabulary";
import { Array as Arr, Match, Option, Predicate, Record as Rec, Schema, pipe } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

/** @hime5 msch.config-literal.literal */
export type Literal = string | number | boolean | null | readonly Literal[] | LiteralObject;

/** @hime5 msch.config-literal.literal-object */
export interface LiteralObject {
  readonly [key: string]: Literal;
}

type Wrapper = Extract<ESTree.Node, { readonly type: (typeof TS_WRAPPER_TYPES)[number] }>;

/** @hime5 msch.config-literal.wrapper-set */
const WRAPPER_TYPES: ReadonlySet<unknown> = new Set<string>(TS_WRAPPER_TYPES);

/** @hime5 msch.config-literal.key-schema */
export const KeySchema = Schema.Union([
  Schema.Struct({ type: Schema.Literal("Identifier"), name: Schema.String }),
  Schema.Struct({ type: Schema.Literal("Literal"), value: Schema.String }),
]);

/** @internal */
export const keySchema = (): typeof KeySchema => KeySchema;

/** @internal */
export const decodeKey = Schema.decodeUnknownOption(KeySchema);

/** @hime5 msch.config-literal.quasi */
const Quasi = Schema.Struct({ value: Schema.Struct({ cooked: Schema.String }) });

/** @hime5 msch.config-literal.property-node */
const PropertyNode = Schema.Struct({
  type: Schema.Literal("Property"),
  computed: Schema.Literal(false),
  key: KeySchema,
  value: Schema.Unknown,
});

/** @hime5 msch.config-literal.object-expression-node */
export const ObjectExpressionNode = Schema.Struct({
  type: Schema.Literal("ObjectExpression"),
  properties: Schema.Array(Schema.Unknown),
});

/** @hime5 msch.config-literal.located-property-node */
export const LocatedPropertyNode = Schema.Struct({
  ...PropertyNode.fields,
  start: Schema.Finite,
});

/** @hime5 msch.config-literal.value-node */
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

const decodeValue = Schema.decodeUnknownOption(ValueNode);

const isPlainObject = Schema.is(
  Schema.Struct({
    type: Schema.Literal("ObjectExpression"),
    properties: Schema.Array(PropertyNode),
  }),
);

const decodeProperty = Schema.decodeUnknownOption(
  Schema.Struct({ type: Schema.Literal("Property"), key: KeySchema, value: Schema.Unknown }),
);

const decodeObject = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal("ObjectExpression"),
    properties: Schema.Array(Schema.Unknown),
  }),
);

export const keyName = (key: typeof KeySchema.Type): string =>
  Match.value(key).pipe(
    Match.discriminatorsExhaustive("type")({
      Identifier: (identifier) => identifier.name,
      Literal: (literal) => literal.value,
    }),
  );

/** @internal */
export const isPropertyNamed =
  (names: readonly string[]) =>
  (node: unknown): node is Readonly<Record<string, unknown>> =>
    Predicate.isReadonlyObject(node) &&
    node["type"] === "Property" &&
    Option.exists(decodeKey(node["key"]), (key) => Arr.contains(names, keyName(key)));

export const isWrapper = Predicate.compose(Predicate.hasProperty("type"), (node): node is Wrapper =>
  WRAPPER_TYPES.has(node.type),
);

/** @internal */
export const unwrapped = (node: unknown): unknown => {
  if (isWrapper(node)) {
    return unwrapped(node.expression);
  }
  return node;
};

export const literalOf = (node: unknown): Option.Option<Literal> =>
  pipe(
    decodeValue(unwrapped(node)),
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

const isObjectNode = Predicate.compose(
  Predicate.isReadonlyObject,
  (node): node is Readonly<Record<string, unknown>> => node["type"] === "ObjectExpression",
);

const namedValues = (object: unknown): ReadonlyMap<string, unknown> =>
  pipe(
    decodeObject(object),
    Option.map(({ properties }) => properties),
    Option.getOrElse((): readonly unknown[] => []),
    Arr.flatMap((property) => Option.toArray(decodeProperty(property))),
    Arr.map(({ key, value }) => [keyName(key), value] as const),
    Arr.reverse,
    (entries) => new Map(entries),
  );

/** @hime5 msch.config-literal.named */
const named = new WeakMap<object, ReadonlyMap<string, unknown>>();

export const propertyValue =
  (name: string) =>
  (object: unknown): Option.Option<unknown> =>
    pipe(
      Option.liftPredicate(unwrapped(object), isObjectNode),
      Option.map((node) => named.getOrInsertComputed(node, namedValues)),
      Option.filter((values) => values.has(name)),
      Option.map((values) => values.get(name)),
    );

export const childrenOf = (node: unknown): readonly unknown[] => {
  if (Arr.isArray(node)) {
    return node;
  }
  if (Predicate.isReadonlyObject(node)) {
    return Rec.values(node);
  }
  return [];
};

const decodeList = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal("ArrayExpression"),
    elements: Schema.Array(Schema.Unknown),
  }),
);

/** @internal */
export const elementsOf = (list: unknown): readonly unknown[] =>
  pipe(
    decodeList(unwrapped(list)),
    Option.map(({ elements }) => elements),
    Option.getOrElse((): readonly unknown[] => []),
  );

const objectsIn = (node: unknown): readonly unknown[] => {
  const nested = pipe(childrenOf(node), Arr.flatMap(objectsIn));
  if (isObjectNode(node)) {
    return [node, ...nested];
  }
  return nested;
};

/** @hime5 msch.config-literal.objects */
const objects = new WeakMap<object, readonly unknown[]>();

const objectsOf = (program: unknown): readonly unknown[] => {
  if (Predicate.isReadonlyObject(program)) {
    return objects.getOrInsertComputed(program, objectsIn);
  }
  return objectsIn(program);
};

export const keyValues =
  (name: string) =>
  (program: unknown): readonly unknown[] =>
    pipe(
      objectsOf(program),
      Arr.flatMap((object) => Option.toArray(propertyValue(name)(object))),
    );

const outermostObjects = (node: unknown): readonly unknown[] => {
  if (isObjectNode(node)) {
    return [node];
  }
  return pipe(childrenOf(node), Arr.flatMap(outermostObjects));
};

export const isWrittenInPlace =
  (name: string) =>
  (program: unknown): boolean =>
    pipe(
      outermostObjects(program),
      Arr.flatMap((object) => Option.toArray(propertyValue(name)(object))),
      Arr.every((value) => isPlainObject(unwrapped(value))),
    );

export const nestedValues =
  ([outer, inner]: readonly [string, string]) =>
  (program: unknown): readonly unknown[] =>
    pipe(
      program,
      keyValues(outer),
      Arr.flatMap((value) => Option.toArray(propertyValue(inner)(value))),
    );

/** @hime5 msch.config-literal.string-node */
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

const decodeStringNode = Schema.decodeUnknownOption(StringNode);

/** @hime5 msch.config-literal.found-string */
export interface FoundString {
  readonly text: string;
  readonly start: number;
}

const textOf = (node: typeof StringNode.Type): string => {
  if (node.type === "Literal") {
    return node.value;
  }
  return node.value.cooked;
};

export const stringsIn = (node: unknown): readonly FoundString[] => {
  const own = pipe(
    decodeStringNode(node),
    Option.map((found) => ({ text: textOf(found), start: found.start })),
    Option.toArray,
  );
  return [...own, ...pipe(childrenOf(node), Arr.flatMap(stringsIn))];
};

/** @internal */
export const decodeLocatedProperty = Schema.decodeUnknownOption(LocatedPropertyNode);

/** @internal */
export const decodeObjectExpression = Schema.decodeUnknownOption(ObjectExpressionNode);
