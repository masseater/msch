import { Array as Arr, Option, Predicate, Schema, String as Str, pipe } from "effect";
import type { Context, ESTree } from "vite-plus/lint/plugins";

/**
 * Key of a cut's narration lines in a video script.
 * @hime5 msch.video-script-ast.say-key
 */
export const SAY = "say";

/**
 * Key of the list of cuts in a video script.
 * @hime5 msch.video-script-ast.cuts-key
 */
export const CUTS = "cuts";

/** Key and value pair of an object literal in a video script. */
export type Property = ESTree.ObjectProperty;

/** Quoted string in a video script, such as one narration line. */
export type StringLiteral = ESTree.StringLiteral;

/** Object literal in a video script, such as the script itself or one cut. */
export type ObjectExpression = ESTree.ObjectExpression;

/** Start and end source offsets that a fix removes or replaces. */
export type Range = [number, number];

/**
 * Index of the start offset in a node's source range.
 * @hime5 msch.video-script-ast.range-start
 */
const START = 0;

/**
 * Index of the end offset in a node's source range.
 * @hime5 msch.video-script-ast.range-end
 */
const END = 1;

/**
 * Distance to the neighboring property when deciding which comma to remove with a property.
 * @hime5 msch.video-script-ast.next
 */
const NEXT = 1;

/** Reads the static name of an object property, ignoring computed keys and spreads. */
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

/** Finds the property with a given key in an object literal. */
export const propertyOf =
  (key: string) =>
  (object: ObjectExpression): Option.Option<Property> =>
    Arr.findFirst(
      object.properties,
      (property): property is Property =>
        property.type === "Property" && Option.contains(keyOf(property), key),
    );

/** Lists the plain properties of an object literal, leaving out spreads. */
export const propertiesOf = (object: ObjectExpression): readonly Property[] =>
  pipe(
    object.properties,
    Arr.filter((property): property is Property => property.type === "Property"),
  );

/** Tells whether a node is a literal holding a string. */
export const isStringLiteral = (node: unknown): node is StringLiteral =>
  Predicate.hasProperty(node, "type") &&
  node.type === "Literal" &&
  Predicate.hasProperty(node, "value") &&
  Predicate.isString(node.value);

/** Strips as, satisfies and non-null assertions so the expression underneath can be inspected. */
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

/** Reads a node as an object literal once type assertions are stripped. */
export const asObject = (node: ESTree.Node): Option.Option<ObjectExpression> =>
  Option.liftPredicate(
    unwrapped(node),
    (value): value is ObjectExpression => value.type === "ObjectExpression",
  );

/** Reads a node as an array literal once type assertions are stripped. */
export const asArray = (node: ESTree.Node): Option.Option<ESTree.ArrayExpression> =>
  Option.liftPredicate(
    unwrapped(node),
    (value): value is ESTree.ArrayExpression => value.type === "ArrayExpression",
  );

/** Lists the string literals inside an array literal, ignoring other elements. */
export const stringsOf = (node: ESTree.Node): readonly StringLiteral[] =>
  pipe(
    asArray(node),
    Option.map(({ elements }) => pipe(elements, Arr.filter(isStringLiteral))),
    Option.getOrElse(() => []),
  );

/** Lists the narration lines of a property when it is the say entry of a cut. */
export const saidOf = (property: Property): readonly StringLiteral[] => {
  if (!Option.contains(keyOf(property), SAY)) {
    return [];
  }
  return stringsOf(property.value);
};

/**
 * Writes a text as a double-quoted JavaScript string with backslashes, quotes and newlines escaped,
 * for use in fixes.
 */
export const quotedOf = (text: string): string =>
  pipe(
    text,
    Str.replaceAll("\\", String.raw`\\`),
    Str.replaceAll('"', String.raw`\"`),
    Str.replaceAll("\n", String.raw`\n`),
    (escaped) => `"${escaped}"`,
  );

/** Computes the source range to delete so a property disappears along with its separating comma. */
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

/** Statement at the top level of a script file. */
type TopLevel = ESTree.Program["body"][number];

/** Lists the variable declarators of a top-level statement, including exported ones. */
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

/**
 * Finds the array literal assigned to a top-level variable, for scripts that keep their cuts in a
 * separate constant.
 */
const declaredArray = (context: Context, name: string): Option.Option<ESTree.ArrayExpression> =>
  pipe(
    context.sourceCode.ast.body,
    Arr.flatMap(declaratorsOf),
    Arr.findFirst(({ id }) => id.type === "Identifier" && id.name === name),
    Option.flatMap(({ init }) => Option.fromNullishOr(init)),
    Option.flatMap(asArray),
  );

/** Lists the object literal elements of an array, such as the cuts of a script. */
const objectsOf = ({ elements }: ESTree.ArrayExpression): readonly ObjectExpression[] =>
  pipe(
    elements,
    Arr.filter(Predicate.isNotNull),
    Arr.flatMap((element) => Option.toArray(asObject(element))),
  );

/** Resolves the cuts entry to an array literal, following a reference to a top-level constant. */
const cutArrayOf =
  (context: Context) =>
  ({ value }: Property): Option.Option<ESTree.ArrayExpression> => {
    if (value.type === "Identifier") {
      return declaredArray(context, value.name);
    }
    return asArray(value);
  };

/** Lists the cut objects of a video script, wherever the cuts array is written. */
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

/** Map from a key to the source text a rule expects there, as given in rule options. */
export const Texts = Schema.Record(Schema.String, Schema.String);

/**
 * Decodes a rule's first option with a schema, falling back to a default when it is missing or
 * invalid.
 */
export const optionsWith =
  <Value>({ schema, fallback }: Readonly<{ schema: Schema.Decoder<Value>; fallback: Value }>) =>
  (options: readonly unknown[]): Value =>
    pipe(
      Arr.head(options),
      Option.flatMap(Schema.decodeUnknownOption(schema)),
      Option.getOrElse(() => fallback),
    );
