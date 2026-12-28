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

/** @hime5 msch.banned-native-strings.sequence-arg-types */
const SEQUENCE_ARG_NODE_TYPES = new Set([
  "array_expression",
  "token_tree",
  "initializer_expression",
  "collection_expression",
  "element_binding_expression",
  "literal_value",
]);

/** @hime5 msch.banned-native-strings.array-creation-types */
const ARRAY_CREATION_NODE_TYPES = new Set([
  "array_creation_expression",
  "implicit_array_creation_expression",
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

const unwrapGoStringConversion = (node: SyntaxNode): Option.Option<SyntaxNode> => {
  if (node.type !== "call_expression") {
    return Option.none();
  }
  const callee = Option.fromNullishOr(node.childForFieldName("function"));
  const isStringType = Option.exists(
    callee,
    (target) => target.type === "identifier" && target.text === "string",
  );
  if (!isStringType) {
    return Option.none();
  }
  const args = Option.fromNullishOr(node.childForFieldName("arguments"));
  return pipe(
    args,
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
  ["keyed_element", "value"],
]);

const unwrapExpressionNode = (node: SyntaxNode): Option.Option<SyntaxNode> => {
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
  return unwrapGoStringConversion(node);
};

export const directStringArg = (node: SyntaxNode | null): Option.Option<string> => {
  if (node === null) {
    return Option.none();
  }
  if (STRING_NODE_TYPES.has(node.type)) {
    return Option.some(decodeStringNode(node));
  }
  return unwrapExpressionNode(node).pipe(Option.flatMap(directStringArg));
};

const macroCollectionArgs = (node: SyntaxNode): Option.Option<SyntaxNode> =>
  Option.orElse(Option.fromNullishOr(node.childForFieldName("arguments")), () =>
    pipe(
      nonNullChildren(node),
      Arr.findFirst(({ type }) => type === "token_tree"),
    ),
  );

const sequenceStringArgs = (node: SyntaxNode): Option.Option<readonly string[]> =>
  Option.some(
    pipe(
      nonNullChildren(node),
      Arr.map((child) => Option.getOrElse(directStringArg(child), () => PLACEHOLDER)),
    ),
  );

/** @hime5 msch.banned-native-strings.collection-child-fields */
const COLLECTION_CHILD_FIELDS = new Map<string, string>([
  ["index_expression", "value"],
  ["slice_expression", "operand"],
  ["composite_literal", "body"],
]);

/** @hime5 msch.banned-native-strings.rust-collection-adapters */
const RUST_COLLECTION_ADAPTERS = new Set(["as_slice", "as_ref", "into_iter", "iter", "to_vec"]);

const collectionFieldChild = (node: SyntaxNode): Option.Option<SyntaxNode> =>
  Option.fromUndefinedOr(COLLECTION_CHILD_FIELDS.get(node.type)).pipe(
    Option.flatMap((field) =>
      Option.fromNullishOr(node.childForFieldName(field)).pipe(
        Option.orElse(() => Arr.head(nonNullChildren(node))),
      ),
    ),
  );

const rustCollectionAdapterTarget = (node: SyntaxNode): Option.Option<SyntaxNode> => {
  if (node.type !== "call_expression") {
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
    Option.filter((callee) => callee.type === "field_expression"),
    Option.filter((callee) =>
      Option.exists(Option.fromNullishOr(callee.childForFieldName("field")), (field) =>
        RUST_COLLECTION_ADAPTERS.has(field.text),
      ),
    ),
    Option.flatMap((callee) => Option.fromNullishOr(callee.childForFieldName("value"))),
  );
};

const arrayCreationInitializer = (node: SyntaxNode): Option.Option<SyntaxNode> => {
  if (!ARRAY_CREATION_NODE_TYPES.has(node.type)) {
    return Option.none();
  }
  return pipe(
    nonNullChildren(node),
    Arr.findFirst(({ type }) => type === "initializer_expression"),
  );
};

const unwrappedCollectionTarget = (node: SyntaxNode): Option.Option<SyntaxNode> =>
  collectionFieldChild(node).pipe(
    Option.orElse(() => rustCollectionAdapterTarget(node)),
    Option.orElse(() => {
      if (node.type === "macro_invocation") {
        return macroCollectionArgs(node);
      }
      return arrayCreationInitializer(node);
    }),
    Option.orElse(() => unwrapExpressionNode(node)),
  );

export const collectionStringArgs = (node: SyntaxNode | null): Option.Option<readonly string[]> => {
  if (node === null) {
    return Option.none();
  }
  if (SEQUENCE_ARG_NODE_TYPES.has(node.type)) {
    return sequenceStringArgs(node);
  }
  return unwrappedCollectionTarget(node).pipe(Option.flatMap(collectionStringArgs));
};
