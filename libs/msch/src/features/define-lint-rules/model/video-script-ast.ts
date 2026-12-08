import { Array as Arr, Option, Predicate, Schema, String as Str, pipe } from "effect";
import type { Context, ESTree } from "vite-plus/lint/plugins";

/** @hime5 msch.video-script-ast.say-key Key of a cut's narration lines in a video script. */
export const SAY = "say";

/** @hime5 msch.video-script-ast.cuts-key Key of the list of cuts in a video script. */
export const CUTS = "cuts";

export type Property = ESTree.ObjectProperty;

export type StringLiteral = ESTree.StringLiteral;

export type ObjectExpression = ESTree.ObjectExpression;

export type Range = [number, number];

/** @hime5 msch.video-script-ast.range-start Index of the start offset in a node's source range. */
const START = 0;

/** @hime5 msch.video-script-ast.range-end Index of the end offset in a node's source range. */
const END = 1;

/** @hime5 msch.video-script-ast.next Distance to the neighboring property when deciding which comma to remove with a property. */
const NEXT = 1;

export const keyOf = (property: ObjectExpression["properties"][number]): Option.Option<string> => {
  if (property.type !== "Property" || property.computed) {
    return Option.none();
  }
  if (property.key.type === "Identifier") {
    return Option.some(property.key.name);
  }
  if (property.key.type === "Literal" && Predicate.isString(property.key.value)) {
    return Option.some(property.key.value);
  }
  return Option.none();
};

export const propertyOf =
  (key: string) =>
  (object: ObjectExpression): Option.Option<Property> =>
    Arr.findFirst(
      object.properties,
      (property): property is Property =>
        property.type === "Property" && Option.contains(keyOf(property), key),
    );

export const propertiesOf = (object: ObjectExpression): readonly Property[] =>
  pipe(
    object.properties,
    Arr.filter((property): property is Property => property.type === "Property"),
  );

export const isStringLiteral = (node: unknown): node is StringLiteral =>
  Predicate.hasProperty(node, "type") &&
  node.type === "Literal" &&
  Predicate.hasProperty(node, "value") &&
  Predicate.isString(node.value);

const unwrapped = (node: ESTree.Node): ESTree.Node => {
  if (
    node.type === "TSAsExpression" ||
    node.type === "TSSatisfiesExpression" ||
    node.type === "TSNonNullExpression"
  ) {
    return unwrapped(node.expression);
  }
  return node;
};

export const asObject = (node: ESTree.Node): Option.Option<ObjectExpression> =>
  Option.liftPredicate(
    unwrapped(node),
    (value): value is ObjectExpression => value.type === "ObjectExpression",
  );

export const asArray = (node: ESTree.Node): Option.Option<ESTree.ArrayExpression> =>
  Option.liftPredicate(
    unwrapped(node),
    (value): value is ESTree.ArrayExpression => value.type === "ArrayExpression",
  );

export const stringsOf = (node: ESTree.Node): readonly StringLiteral[] =>
  pipe(
    asArray(node),
    Option.map(({ elements }) => pipe(elements, Arr.filter(isStringLiteral))),
    Option.getOrElse(() => []),
  );

export const saidOf = (property: Property): readonly StringLiteral[] => {
  if (!Option.contains(keyOf(property), SAY)) {
    return [];
  }
  return stringsOf(property.value);
};

export const quotedOf = (text: string): string =>
  pipe(
    text,
    Str.replaceAll("\\", String.raw`\\`),
    Str.replaceAll('"', String.raw`\"`),
    Str.replaceAll("\n", String.raw`\n`),
    (escaped) => `"${escaped}"`,
  );

export const removedRange = ({
  object,
  property,
}: Readonly<{ object: ObjectExpression; property: Property }>): Range => {
  const index = object.properties.indexOf(property);
  const next = Arr.get(object.properties, index + NEXT);
  if (Option.isSome(next)) {
    return [property.range[START], next.value.range[START]];
  }
  return pipe(
    Arr.get(object.properties, index - NEXT),
    Option.map((previous): Range => [previous.range[END], property.range[END]]),
    Option.getOrElse((): Range => [property.range[START], property.range[END]]),
  );
};

type TopLevel = ESTree.Program["body"][number];

const declaratorsOf = (statement: TopLevel): readonly ESTree.VariableDeclarator[] => {
  if (statement.type === "VariableDeclaration") {
    return statement.declarations;
  }
  if (statement.type === "ExportNamedDeclaration") {
    return pipe(
      Option.fromNullishOr(statement.declaration),
      Option.filter(
        (declaration): declaration is ESTree.VariableDeclaration =>
          declaration.type === "VariableDeclaration",
      ),
      Option.map(({ declarations }) => declarations),
      Option.getOrElse(() => []),
    );
  }
  return [];
};

const declaredArray = (context: Context, name: string): Option.Option<ESTree.ArrayExpression> =>
  pipe(
    context.sourceCode.ast.body,
    Arr.flatMap(declaratorsOf),
    Arr.findFirst(({ id }) => id.type === "Identifier" && id.name === name),
    Option.flatMap(({ init }) => Option.fromNullishOr(init)),
    Option.flatMap(asArray),
  );

const objectsOf = ({ elements }: ESTree.ArrayExpression): readonly ObjectExpression[] =>
  pipe(
    elements,
    Arr.filter(Predicate.isNotNull),
    Arr.flatMap((element) => Option.toArray(asObject(element))),
  );

const cutArrayOf =
  (context: Context) =>
  ({ value }: Property): Option.Option<ESTree.ArrayExpression> => {
    if (value.type === "Identifier") {
      return declaredArray(context, value.name);
    }
    return asArray(value);
  };

export const cutsOf = ({
  context,
  script,
}: Readonly<{ context: Context; script: ObjectExpression }>): readonly ObjectExpression[] =>
  pipe(
    propertyOf(CUTS)(script),
    Option.flatMap(cutArrayOf(context)),
    Option.map(objectsOf),
    Option.getOrElse(() => []),
  );

export const Texts = Schema.Record(Schema.String, Schema.String);

export const optionsWith =
  <Value>({ schema, fallback }: Readonly<{ schema: Schema.Decoder<Value>; fallback: Value }>) =>
  (options: readonly unknown[]): Value =>
    pipe(
      Arr.head(options),
      Option.flatMap(Schema.decodeUnknownOption(schema)),
      Option.getOrElse(() => fallback),
    );
