import { TREE_SITTER_GRAMMAR } from "@r_masseater/msch-vocabulary";
import type { readTree } from "@r_masseater/msch-workspace/tree-sitter";
import { Array as Arr, Option, pipe } from "effect";

import { decodeStringNode } from "./banned-native-literals.ts";

type SyntaxNode = Parameters<Parameters<typeof readTree>[0]["read"]>[0];

/** @hime5 msch.banned-native-strings.start */
const START = 0;

/** @hime5 msch.banned-native-strings.alone */
const ALONE = 1;

/** @hime5 msch.banned-native-strings.unary-token-count */
const UNARY_TOKEN_COUNT = 2;

/** @hime5 msch.banned-native-strings.placeholder */
export const PLACEHOLDER = "_";

/** @hime5 msch.banned-native-strings.wrapper-element-types */
const WRAPPER_ELEMENT_TYPES = new Set(["argument", "collection_element", "literal_element"]);

/** @hime5 msch.banned-native-strings.comment-node-types */
const COMMENT_NODE_TYPES = new Set(["comment", "line_comment", "block_comment"]);

export const nonNullChildren = (node: SyntaxNode): readonly SyntaxNode[] =>
  pipe(
    node.namedChildren,
    Arr.filter(
      (child): child is SyntaxNode => child !== null && !COMMENT_NODE_TYPES.has(child.type),
    ),
  );

export const nonCommentTokens = (node: SyntaxNode): readonly SyntaxNode[] =>
  pipe(
    node.children,
    Arr.filter(
      (child): child is SyntaxNode => child !== null && !COMMENT_NODE_TYPES.has(child.type),
    ),
  );

/** @hime5 msch.banned-native-strings.value-wrapper-types */
const VALUE_WRAPPER_TYPES = new Set([
  "parenthesized_expression",
  "postfix_unary_expression",
  "variadic_argument",
]);

/** @hime5 msch.banned-native-strings.zero-arg-string-methods */
const ZERO_ARG_STRING_METHODS = new Set([
  "to_string",
  "to_owned",
  "as_str",
  "as_mut_str",
  "as_ref",
  "into",
  "clone",
  "deref",
  "ToString",
  "Clone",
]);

const memberNameText = (nameNode: SyntaxNode): string => {
  if (nameNode.type === "generic_name") {
    return Option.match(Arr.head(nonNullChildren(nameNode)), {
      onNone: () => nameNode.text,
      onSome: ({ text }) => text,
    });
  }
  return nameNode.text;
};

/** @hime5 msch.banned-native-strings.callee-wrapper-types */
const CALLEE_WRAPPER_TYPES = new Set([
  "parenthesized_expression",
  "postfix_unary_expression",
  "bracketed_type",
]);

export const unwrapCallee = (callee: SyntaxNode): SyntaxNode => {
  if (callee.type === "generic_function") {
    return Option.match(Option.fromNullishOr(callee.childForFieldName("function")), {
      onNone: () => callee,
      onSome: unwrapCallee,
    });
  }
  if (CALLEE_WRAPPER_TYPES.has(callee.type)) {
    const inner = nonNullChildren(callee);
    if (inner.length === ALONE) {
      return Option.match(Option.fromUndefinedOr(inner[START]), {
        onNone: () => callee,
        onSome: unwrapCallee,
      });
    }
  }
  return callee;
};

const combineCalleeSegments = (
  prefix: Option.Option<string>,
  separator: string,
  leaf: Option.Option<string>,
): Option.Option<string> =>
  pipe(
    leaf,
    Option.map((name) =>
      Option.match(prefix, {
        onNone: () => name,
        onSome: (head) => `${head}${separator}${name}`,
      }),
    ),
  );

const fieldCalleeText = (
  node: SyntaxNode,
  field: string,
  render: (child: SyntaxNode) => string,
): Option.Option<string> => Option.map(Option.fromNullishOr(node.childForFieldName(field)), render);

/** @hime5 msch.banned-native-strings.callee-segment-spec */
type CalleeSegmentSpec = readonly [
  left: string,
  separator: string,
  right: string,
  stripGenericLeaf: boolean,
];

/** @hime5 msch.banned-native-strings.callee-segment-specs */
const CALLEE_SEGMENT_SPECS = new Map<string, CalleeSegmentSpec>([
  ["selector_expression", ["operand", ".", "field", false]],
  ["member_access_expression", ["expression", ".", "name", true]],
  ["qualified_name", ["qualifier", ".", "name", true]],
  ["alias_qualified_name", ["alias", "::", "name", true]],
  ["scoped_identifier", ["path", "::", "name", false]],
  ["scoped_type_identifier", ["path", "::", "name", false]],
]);

const leafCalleeText = (node: SyntaxNode, stripGenericLeaf: boolean): string => {
  if (stripGenericLeaf) {
    return memberNameText(node);
  }
  return node.text;
};

export const normalizedCalleeText = (raw: SyntaxNode): string => {
  const target = unwrapCallee(raw);
  const spec = Option.fromUndefinedOr(CALLEE_SEGMENT_SPECS.get(target.type));
  if (Option.isNone(spec)) {
    return target.text;
  }
  const [left, separator, right, stripGenericLeaf] = spec.value;
  return Option.getOrElse(
    combineCalleeSegments(
      fieldCalleeText(target, left, normalizedCalleeText),
      separator,
      fieldCalleeText(target, right, (child) => leafCalleeText(child, stripGenericLeaf)),
    ),
    () => target.text,
  );
};

const memberReceiverOf = (
  callee: SyntaxNode,
  methods: ReadonlySet<string>,
): Option.Option<SyntaxNode> => {
  if (callee.type === "field_expression") {
    const matches = Option.exists(
      Option.fromNullishOr(callee.childForFieldName("field")),
      (field) => methods.has(field.text),
    );
    if (matches) {
      return Option.fromNullishOr(callee.childForFieldName("value"));
    }
    return Option.none();
  }
  if (callee.type === "member_access_expression") {
    const matches = Option.exists(Option.fromNullishOr(callee.childForFieldName("name")), (name) =>
      methods.has(memberNameText(name)),
    );
    if (matches) {
      return Option.fromNullishOr(callee.childForFieldName("expression"));
    }
  }
  return Option.none();
};

export const zeroArgMethodReceiver = (
  node: SyntaxNode,
  methods: ReadonlySet<string>,
): Option.Option<SyntaxNode> => {
  if (node.type !== "call_expression" && node.type !== "invocation_expression") {
    return Option.none();
  }
  const hasArgs = Option.exists(
    Option.fromNullishOr(node.childForFieldName("arguments")),
    (args) => nonNullChildren(args).length > START,
  );
  if (hasArgs) {
    return Option.none();
  }
  return Option.fromNullishOr(node.childForFieldName("function")).pipe(
    Option.map(unwrapCallee),
    Option.flatMap((callee) => memberReceiverOf(callee, methods)),
  );
};

/** @hime5 msch.banned-native-strings.go-string-conversion-types */
const GO_STRING_CONVERSION_TYPES = new Set(["string"]);

export const unwrapGoTypeConversion = (
  node: SyntaxNode,
  typeNames: ReadonlySet<string>,
): Option.Option<SyntaxNode> => {
  if (node.tree.language.name !== TREE_SITTER_GRAMMAR.go || node.type !== "call_expression") {
    return Option.none();
  }
  const callee = Option.map(Option.fromNullishOr(node.childForFieldName("function")), unwrapCallee);
  const matchesType = Option.exists(
    callee,
    (target) => target.type === "identifier" && typeNames.has(target.text),
  );
  if (!matchesType) {
    return Option.none();
  }
  return pipe(
    Option.fromNullishOr(node.childForFieldName("arguments")),
    Option.map(nonNullChildren),
    Option.filter((items) => items.length === ALONE),
    Option.flatMap(Arr.head),
  );
};

/** @hime5 msch.banned-native-strings.value-child-fields */
const VALUE_CHILD_FIELDS = new Map<string, string>([
  ["cast_expression", "value"],
  ["type_cast_expression", "value"],
  ["type_conversion_expression", "operand"],
  ["as_expression", "left"],
  ["keyed_element", "value"],
]);

/** @hime5 msch.banned-native-strings.rust-block-wrappers */
const RUST_BLOCK_WRAPPERS = new Set(["unsafe_block", "const_block"]);

/** @hime5 msch.banned-native-strings.rust-block-types */
export const RUST_BLOCK_NODE_TYPES = new Set(["block", ...RUST_BLOCK_WRAPPERS]);

/** @hime5 msch.banned-native-strings.rust-non-tail-statements */
const RUST_NON_TAIL_TYPES = new Set(["expression_statement", "let_declaration", "empty_statement"]);

export const unterminatedBlockInStatement = (node: SyntaxNode): Option.Option<SyntaxNode> => {
  if (node.type !== "expression_statement") {
    return Option.none();
  }
  const tokens = nonCommentTokens(node);
  if (tokens.length !== ALONE) {
    return Option.none();
  }
  return pipe(
    Arr.head(tokens),
    Option.filter((child) => RUST_BLOCK_NODE_TYPES.has(child.type)),
  );
};

const unwrapRustBlockTail = (node: SyntaxNode): Option.Option<SyntaxNode> => {
  if (RUST_BLOCK_WRAPPERS.has(node.type)) {
    return Arr.findLast(nonNullChildren(node), ({ type }) => type === "block");
  }
  if (node.type === "block") {
    return pipe(
      Arr.last(nonNullChildren(node)),
      Option.flatMap((tail) =>
        Option.orElse(unterminatedBlockInStatement(tail), () =>
          Option.liftPredicate(tail, (item) => !RUST_NON_TAIL_TYPES.has(item.type)),
        ),
      ),
    );
  }
  return Option.none();
};

const unwrapPointerUnary = (node: SyntaxNode): Option.Option<SyntaxNode> => {
  if (node.type !== "unary_expression" && node.type !== "prefix_unary_expression") {
    return Option.none();
  }
  const tokens = nonCommentTokens(node);
  if (tokens.length !== UNARY_TOKEN_COUNT) {
    return Option.none();
  }
  const [operator, operand] = tokens;
  if (
    Option.exists(
      Option.fromUndefinedOr(operator),
      (token) => token.type === "*" || token.type === "&",
    )
  ) {
    return Option.fromUndefinedOr(operand);
  }
  return Option.none();
};

export const unwrapExpressionNode = (node: SyntaxNode): Option.Option<SyntaxNode> => {
  if (node.type === "reference_expression") {
    return Option.fromNullishOr(node.childForFieldName("value")).pipe(
      Option.orElse(() => Arr.head(nonNullChildren(node))),
    );
  }
  const byField = Option.fromUndefinedOr(VALUE_CHILD_FIELDS.get(node.type)).pipe(
    Option.flatMap((field) => Option.fromNullishOr(node.childForFieldName(field))),
  );
  if (Option.isSome(byField)) {
    return byField;
  }
  if (VALUE_WRAPPER_TYPES.has(node.type)) {
    return Arr.head(nonNullChildren(node));
  }
  if (WRAPPER_ELEMENT_TYPES.has(node.type)) {
    return Arr.findLast(nonNullChildren(node), (child) => child.type !== "name_colon");
  }
  return Option.orElse(unwrapPointerUnary(node), () => unwrapRustBlockTail(node));
};

export const directStringArg = (node: SyntaxNode | null): Option.Option<string> => {
  if (node === null) {
    return Option.none();
  }
  const literal = decodeStringNode(node, nonNullChildren, PLACEHOLDER);
  if (Option.isSome(literal)) {
    return literal;
  }
  return zeroArgMethodReceiver(node, ZERO_ARG_STRING_METHODS).pipe(
    Option.orElse(() => unwrapGoTypeConversion(node, GO_STRING_CONVERSION_TYPES)),
    Option.orElse(() => unwrapExpressionNode(node)),
    Option.flatMap(directStringArg),
  );
};
