import {
  Array as Arr,
  Option,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

export type IdentifierNode = Extract<ESTree.Node, { readonly type: "Identifier" }>;

export type PropertyNode = Extract<ESTree.ObjectPropertyKind, { readonly type: "Property" }>;

export type FunctionNode = Extract<
  ESTree.Node,
  { readonly type: "ArrowFunctionExpression" | "FunctionExpression" | "FunctionDeclaration" }
>;

type ArrayPatternNode = Extract<ESTree.Node, { readonly type: "ArrayPattern" }>;

type ObjectPatternNode = Extract<ESTree.Node, { readonly type: "ObjectPattern" }>;

/** @hime5 msch.oracle-rules.ast-walk.zero */
const ZERO = 0;

/** @hime5 msch.oracle-rules.ast-walk.skipped-keys */
const SKIPPED_KEYS: readonly string[] = [
  "parent",
  "loc",
  "range",
  "start",
  "end",
  "tokens",
  "comments",
];

/** @hime5 msch.oracle-rules.ast-walk.oracle-property-name */
export const ORACLE_PROPERTY_NAME = "oracleProperty";

/** @hime5 msch.oracle-rules.ast-walk.driver-slot */
const DRIVER_SLOT = "driver";

/** @hime5 msch.oracle-rules.ast-walk.calibrations-slot */
const CALIBRATIONS_SLOT = "calibrations";

/** @hime5 msch.oracle-rules.ast-walk.unknown-record-schema */
const UnknownRecordSchema = Schema.Record(Schema.String, Schema.Unknown);

const decodeUnknownRecord = Schema.decodeUnknownOption(UnknownRecordSchema);

const isEstreeNode = (value: unknown): value is ESTree.Node =>
  Predicate.isObject(value) && "type" in value && Predicate.isString(value["type"]);

const extractNodesFromValue = (value: unknown): readonly ESTree.Node[] => {
  if (isEstreeNode(value)) {
    return [value];
  }
  if (Arr.isArray(value)) {
    return pipe(value, Arr.filter(isEstreeNode));
  }
  return [];
};

export const childNodesOf = (node: ESTree.Node): readonly ESTree.Node[] =>
  Option.match(decodeUnknownRecord(node), {
    onNone: (): readonly ESTree.Node[] => [],
    onSome: (record) =>
      pipe(
        Rec.toEntries(record),
        Arr.flatMap(([key, value]): readonly ESTree.Node[] => {
          if (Arr.contains(SKIPPED_KEYS, key)) {
            return [];
          }
          return extractNodesFromValue(value);
        }),
      ),
  });

const unwrapOnce = (node: ESTree.Node): Option.Option<ESTree.Node> => {
  if (
    node.type === "TSAsExpression" ||
    node.type === "TSSatisfiesExpression" ||
    node.type === "TSNonNullExpression" ||
    node.type === "TSInstantiationExpression" ||
    node.type === "ChainExpression" ||
    node.type === "ParenthesizedExpression"
  ) {
    return Option.some(node.expression);
  }
  return Option.none();
};

export const unwrapExpression = (node: ESTree.Node): ESTree.Node => {
  let current = node;
  let next = unwrapOnce(current);
  while (Option.isSome(next)) {
    current = next.value;
    next = unwrapOnce(current);
  }
  return current;
};

export const staticStringOf = (node: ESTree.Node): Option.Option<string> => {
  const inner = unwrapExpression(node);
  if (inner.type === "Literal" && Predicate.isString(inner.value)) {
    return Option.some(inner.value);
  }
  if (inner.type === "TemplateLiteral" && inner.expressions.length === ZERO) {
    return pipe(
      Arr.head(inner.quasis),
      Option.flatMap((quasi) => Option.fromNullishOr(quasi.value.cooked)),
    );
  }
  return Option.none();
};

export const staticNumberOf = (node: ESTree.Node): Option.Option<number> => {
  const inner = unwrapExpression(node);
  if (inner.type === "Literal" && Predicate.isNumber(inner.value)) {
    return Option.some(inner.value);
  }
  if (inner.type === "UnaryExpression" && (inner.operator === "-" || inner.operator === "+")) {
    return pipe(
      staticNumberOf(inner.argument),
      Option.map((value) => {
        if (inner.operator === "-") {
          return -value;
        }
        return value;
      }),
    );
  }
  return Option.none();
};

export const propertyKeyName = (prop: PropertyNode): Option.Option<string> => {
  if (!prop.computed && prop.key.type === "Identifier") {
    return Option.some(prop.key.name);
  }
  return staticStringOf(prop.key);
};

export const objectPropertyOf = (
  obj: ESTree.ObjectExpression,
  name: string,
): Option.Option<PropertyNode> =>
  pipe(
    obj.properties,
    Arr.filter((entry): entry is PropertyNode => entry.type === "Property"),
    Arr.findFirst((entry) => Option.contains(propertyKeyName(entry), name)),
  );

const memberSegmentOf = (node: ESTree.MemberExpression): Option.Option<string> => {
  if (!node.computed && node.property.type === "Identifier") {
    return Option.some(node.property.name);
  }
  return staticStringOf(node.property);
};

const appendMemberSegment = (
  prefix: readonly string[],
  node: ESTree.MemberExpression,
): readonly string[] => {
  const segment = memberSegmentOf(node);
  if (Option.isNone(segment) || prefix.length === ZERO) {
    return [];
  }
  return [...prefix, segment.value];
};

export const memberChainOf = (node: ESTree.Node): readonly string[] => {
  const inner = unwrapExpression(node);
  if (inner.type === "Identifier") {
    return [inner.name];
  }
  if (inner.type === "MemberExpression") {
    return appendMemberSegment(memberChainOf(inner.object), inner);
  }
  return [];
};

export const calleeChainOf = (callee: ESTree.Node): readonly string[] => {
  const inner = unwrapExpression(callee);
  if (inner.type === "CallExpression") {
    return calleeChainOf(inner.callee);
  }
  if (inner.type === "MemberExpression") {
    return appendMemberSegment(calleeChainOf(inner.object), inner);
  }
  return memberChainOf(inner);
};

export const isOraclePropertyCall = (node: ESTree.CallExpression): boolean => {
  const callee = unwrapExpression(node.callee);
  return callee.type === "Identifier" && callee.name === ORACLE_PROPERTY_NAME;
};

export const oracleOptionsObjectOf = (
  call: ESTree.CallExpression,
): Option.Option<ESTree.ObjectExpression> =>
  pipe(
    Arr.head(call.arguments),
    Option.map(unwrapExpression),
    Option.filter((arg): arg is ESTree.ObjectExpression => arg.type === "ObjectExpression"),
  );

const arrayPatternNames = (
  pattern: ArrayPatternNode,
  collect: (node: ESTree.Node) => readonly string[],
): readonly string[] => {
  const elements: readonly (ESTree.Node | null)[] = pattern.elements;
  return pipe(elements, Arr.filter(Predicate.isNotNull), Arr.flatMap(collect));
};

const objectPatternNames = (
  pattern: ObjectPatternNode,
  collect: (node: ESTree.Node) => readonly string[],
): readonly string[] =>
  pipe(
    pattern.properties,
    Arr.flatMap((prop) => {
      if (prop.type === "RestElement") {
        return collect(prop.argument);
      }
      return collect(prop.value);
    }),
  );

const nestedPatternNames = (
  pattern: ESTree.Node,
  collect: (node: ESTree.Node) => readonly string[],
): readonly string[] => {
  if (pattern.type === "ArrayPattern") {
    return arrayPatternNames(pattern, collect);
  }
  if (pattern.type === "ObjectPattern") {
    return objectPatternNames(pattern, collect);
  }
  return [];
};

export const patternBindingNames = (pattern: ESTree.Node): readonly string[] => {
  if (pattern.type === "Identifier") {
    return [pattern.name];
  }
  if (pattern.type === "AssignmentPattern") {
    return patternBindingNames(pattern.left);
  }
  if (pattern.type === "RestElement") {
    return patternBindingNames(pattern.argument);
  }
  return nestedPatternNames(pattern, patternBindingNames);
};

export const isNonEmptyStringValue = (node: ESTree.Node): boolean =>
  Option.match(staticStringOf(node), {
    onNone: () => true,
    onSome: (value) => !Str.isEmpty(Str.trim(value)),
  });

const calibrationEntrySlots = (element: ESTree.Node): readonly ESTree.Node[] => {
  const inner = unwrapExpression(element);
  if (inner.type !== "ObjectExpression") {
    return [inner];
  }
  return pipe(
    inner.properties,
    Arr.flatMap((calProp): readonly ESTree.Node[] => {
      if (calProp.type !== "Property") {
        return [calProp];
      }
      if (Option.contains(propertyKeyName(calProp), DRIVER_SLOT)) {
        return [];
      }
      return [calProp.value];
    }),
  );
};

export const collectNonDriverSlots = (
  options: ESTree.ObjectExpression,
  extraExcluded: readonly string[],
): readonly ESTree.Node[] =>
  pipe(
    options.properties,
    Arr.flatMap((prop): readonly ESTree.Node[] => {
      if (prop.type !== "Property") {
        return [prop];
      }
      const key = propertyKeyName(prop);
      if (
        Option.contains(key, DRIVER_SLOT) ||
        Option.exists(key, (name) => Arr.contains(extraExcluded, name))
      ) {
        return [];
      }
      if (Option.contains(key, CALIBRATIONS_SLOT)) {
        const value = unwrapExpression(prop.value);
        if (value.type === "ArrayExpression") {
          return pipe(
            value.elements,
            Arr.filter(Predicate.isNotNull),
            Arr.flatMap(calibrationEntrySlots),
          );
        }
      }
      return [prop.value];
    }),
  );
