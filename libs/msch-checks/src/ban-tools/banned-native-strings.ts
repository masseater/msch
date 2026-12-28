import { TREE_SITTER_GRAMMAR } from "@r_masseater/msch-vocabulary";
import type { readTree } from "@r_masseater/msch-workspace/tree-sitter";
import { Array as Arr, Option, Schema, String as Str, pipe } from "effect";

type SyntaxNode = Parameters<Parameters<typeof readTree>[0]["read"]>[0];

/** @hime5 msch.banned-native-strings.start */
const START = 0;

/** @hime5 msch.banned-native-strings.next */
const NEXT = 1;

/** @hime5 msch.banned-native-strings.quote-width */
const QUOTE_WIDTH = 1;

/** @hime5 msch.banned-native-strings.double-quote-width */
const DOUBLE_QUOTE_WIDTH = 2;

/** @hime5 msch.banned-native-strings.triple-quote-width */
const TRIPLE_QUOTE_WIDTH = 3;

/** @hime5 msch.banned-native-strings.hex-radix */
const HEX_RADIX = 16;

/** @hime5 msch.banned-native-strings.max-code-point */
const MAX_CODE_POINT = 1_114_111;

/** @hime5 msch.banned-native-strings.placeholder */
export const PLACEHOLDER = "_";

/** @hime5 msch.banned-native-strings.string-node-types */
const STRING_NODE_TYPES = new Set([
  "string_literal",
  "interpreted_string_literal",
  "interpolated_string_expression",
  "raw_string_literal",
  "verbatim_string_literal",
]);

/** @hime5 msch.banned-native-strings.content-node-types */
const CONTENT_NODE_TYPES = new Set([
  "string_content",
  "string_literal_content",
  "interpreted_string_literal_content",
  "raw_string_content",
  "raw_string_literal_content",
]);

/** @hime5 msch.banned-native-strings.delimiter-node-types */
const DELIMITER_NODE_TYPES = new Set([
  "interpolation_start",
  "interpolation_quote",
  "raw_string_start",
  "raw_string_end",
]);

/** @hime5 msch.banned-native-strings.simple-escapes */
const SIMPLE_ESCAPES = new Map<string, string>([
  [String.raw`\'`, "'"],
  [String.raw`\0`, "\0"],
  [String.raw`\a`, "\u0007"],
  [String.raw`\v`, "\v"],
  [String.raw`\e`, "\u001B"],
]);

/** @hime5 msch.banned-native-strings.wrapper-element-types */
const WRAPPER_ELEMENT_TYPES = new Set(["argument", "collection_element", "literal_element"]);

const decodeJsonString = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.String));

const leadingCount = (raw: string, start: number, char: string): number => {
  let count = START;
  while (raw[start + count] === char) {
    count += NEXT;
  }
  return count;
};

const trimRawMultiline = (inner: string): string => {
  if (Str.includes("\n")(inner)) {
    return Str.trim(inner);
  }
  return inner;
};

const unquoteCsharpRaw = (raw: string): Option.Option<string> => {
  const dollars = leadingCount(raw, START, "$");
  const quotes = leadingCount(raw, dollars, '"');
  if (quotes < TRIPLE_QUOTE_WIDTH) {
    return Option.none();
  }
  const tail = Str.repeat(quotes)('"');
  if (!Str.endsWith(tail)(raw) || raw.length < dollars + quotes + quotes) {
    return Option.none();
  }
  return Option.some(trimRawMultiline(Str.slice(dollars + quotes, raw.length - quotes)(raw)));
};

const rustRawPrefixStart = (raw: string): Option.Option<number> => {
  if (Str.startsWith("r")(raw)) {
    return Option.some(NEXT);
  }
  if (Str.startsWith("br")(raw)) {
    return Option.some(DOUBLE_QUOTE_WIDTH);
  }
  return Option.none();
};

const unquoteRustRaw = (raw: string): Option.Option<string> => {
  const hashStart = rustRawPrefixStart(raw);
  if (Option.isNone(hashStart)) {
    return Option.none();
  }
  const hashes = leadingCount(raw, hashStart.value, "#");
  const quoteAt = hashStart.value + hashes;
  const tail = `"${Str.repeat(hashes)("#")}`;
  if (raw[quoteAt] !== '"' || !Str.endsWith(tail)(raw)) {
    return Option.none();
  }
  return Option.some(Str.slice(quoteAt + NEXT, raw.length - NEXT - hashes)(raw));
};

const verbatimPrefixWidth = (raw: string): number => {
  if (
    (Str.startsWith('$@"')(raw) || Str.startsWith('@$"')(raw)) &&
    raw.length > TRIPLE_QUOTE_WIDTH
  ) {
    return TRIPLE_QUOTE_WIDTH;
  }
  if (Str.startsWith('@"')(raw) && raw.length > DOUBLE_QUOTE_WIDTH) {
    return DOUBLE_QUOTE_WIDTH;
  }
  return START;
};

const unquoteVerbatim = (raw: string): Option.Option<string> => {
  const prefixWidth = verbatimPrefixWidth(raw);
  if (prefixWidth === START || !Str.endsWith('"')(raw)) {
    return Option.none();
  }
  return Option.some(
    pipe(Str.slice(prefixWidth, raw.length - QUOTE_WIDTH)(raw), Str.replaceAll('""', '"')),
  );
};

const isQuotedBy = (raw: string, mark: string): boolean =>
  raw.length >= DOUBLE_QUOTE_WIDTH && Str.startsWith(mark)(raw) && Str.endsWith(mark)(raw);

const decodeHexEscape = (raw: string): Option.Option<string> => {
  const prefix = Str.slice(START, DOUBLE_QUOTE_WIDTH)(raw);
  if (prefix !== String.raw`\x` && prefix !== String.raw`\u` && prefix !== String.raw`\U`) {
    return Option.none();
  }
  const body = Str.slice(DOUBLE_QUOTE_WIDTH)(raw);
  const digits = pipe(body, Str.replaceAll("{", ""), Str.replaceAll("}", ""));
  const code = Number.parseInt(digits, HEX_RADIX);
  if (Number.isNaN(code) || code < START || code > MAX_CODE_POINT) {
    return Option.none();
  }
  return Option.some(String.fromCodePoint(code));
};

const decodeEscapeSequence = (raw: string): string => {
  const json = decodeJsonString(`"${raw}"`);
  if (Option.isSome(json)) {
    return json.value;
  }
  const simple = Option.fromNullishOr(SIMPLE_ESCAPES.get(raw));
  if (Option.isSome(simple)) {
    return simple.value;
  }
  return decodeHexEscape(raw).pipe(Option.getOrElse(() => Str.slice(NEXT)(raw)));
};

const unquote = (raw: string): string => {
  const special = pipe(
    unquoteVerbatim(raw),
    Option.orElse(() => unquoteCsharpRaw(raw)),
    Option.orElse(() => unquoteRustRaw(raw)),
  );
  if (Option.isSome(special)) {
    return special.value;
  }
  if (isQuotedBy(raw, '"')) {
    return Option.getOrElse(decodeJsonString(raw), () =>
      Str.slice(QUOTE_WIDTH, raw.length - QUOTE_WIDTH)(raw),
    );
  }
  if (isQuotedBy(raw, "`")) {
    return Str.slice(QUOTE_WIDTH, raw.length - QUOTE_WIDTH)(raw);
  }
  return raw;
};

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

const isStringPartNode = (node: SyntaxNode): boolean =>
  CONTENT_NODE_TYPES.has(node.type) ||
  DELIMITER_NODE_TYPES.has(node.type) ||
  node.type === "escape_sequence" ||
  node.type === "interpolation";

const isMultilineRawDelimiter = (node: SyntaxNode): boolean =>
  (node.type === "raw_string_start" || node.type === "interpolation_quote") &&
  node.text.length >= TRIPLE_QUOTE_WIDTH;

const stringPartText = (child: SyntaxNode, verbatimInterpolated: boolean): string => {
  if (CONTENT_NODE_TYPES.has(child.type)) {
    if (verbatimInterpolated) {
      return Str.replaceAll('""', '"')(child.text);
    }
    return child.text;
  }
  if (child.type === "escape_sequence") {
    return decodeEscapeSequence(child.text);
  }
  if (child.type === "interpolation") {
    return PLACEHOLDER;
  }
  return "";
};

const isVerbatimInterpolatedNode = (children: readonly SyntaxNode[]): boolean =>
  pipe(
    children,
    Arr.some((child) => child.type === "interpolation_start" && Str.includes("@")(child.text)),
  );

const decodeStringNode = (node: SyntaxNode): string => {
  const children = nonNullChildren(node);
  if (!pipe(children, Arr.some(isStringPartNode))) {
    return unquote(node.text);
  }
  const verbatimInterpolated = isVerbatimInterpolatedNode(children);
  const joined = pipe(
    children,
    Arr.map((child) => stringPartText(child, verbatimInterpolated)),
    Arr.join(""),
  );
  if (pipe(children, Arr.some(isMultilineRawDelimiter))) {
    return trimRawMultiline(joined);
  }
  return joined;
};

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
    if (inner.length === NEXT) {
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
    Option.filter((items) => items.length === NEXT),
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
  if (tokens.length !== NEXT) {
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
  if (tokens.length !== DOUBLE_QUOTE_WIDTH) {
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
  if (STRING_NODE_TYPES.has(node.type)) {
    return Option.some(decodeStringNode(node));
  }
  return zeroArgMethodReceiver(node, ZERO_ARG_STRING_METHODS).pipe(
    Option.orElse(() => unwrapGoTypeConversion(node, GO_STRING_CONVERSION_TYPES)),
    Option.orElse(() => unwrapExpressionNode(node)),
    Option.flatMap(directStringArg),
  );
};
