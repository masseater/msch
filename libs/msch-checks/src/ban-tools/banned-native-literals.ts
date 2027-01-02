import { TREE_SITTER_GRAMMAR } from "@r_masseater/msch-vocabulary";
import { readTree } from "@r_masseater/msch-workspace/tree-sitter";
import { Array as Arr, Option, Schema, String as Str, pipe } from "effect";

import {
  normalizeBracedUnicodeBody,
  normalizeRustUnicodeEscapes,
} from "./banned-native-rust-source.ts";

type SyntaxNode = Parameters<Parameters<typeof readTree>[0]["read"]>[0];

/** @hime5 msch.banned-native-literals.start */
const START = 0;

/** @hime5 msch.banned-native-literals.step */
const STEP = 1;

/** @hime5 msch.banned-native-literals.character-width */
const CHARACTER_WIDTH = 1;

/** @hime5 msch.banned-native-literals.head */
const HEAD = 1;

/** @hime5 msch.banned-native-literals.quote-width */
const QUOTE_WIDTH = 1;

/** @hime5 msch.banned-native-literals.double-quote-width */
const DOUBLE_QUOTE_WIDTH = 2;

/** @hime5 msch.banned-native-literals.triple-quote-width */
const TRIPLE_QUOTE_WIDTH = 3;

/** @hime5 msch.banned-native-literals.octal-radix */
const OCTAL_RADIX = 8;

/** @hime5 msch.banned-native-literals.octal-escape-width */
const OCTAL_ESCAPE_WIDTH = 4;

/** @hime5 msch.banned-native-literals.max-octal-byte */
const MAX_OCTAL_BYTE = 255;

/** @hime5 msch.banned-native-literals.hex-radix */
const HEX_RADIX = 16;

/** @hime5 msch.banned-native-literals.max-code-point */
const MAX_CODE_POINT = 1_114_111;

/** @hime5 msch.banned-native-literals.string-node-types */
const STRING_NODE_TYPES = new Set([
  "string_literal",
  "interpreted_string_literal",
  "interpolated_string_expression",
  "raw_string_literal",
  "verbatim_string_literal",
]);

/** @hime5 msch.banned-native-literals.content-node-types */
const CONTENT_NODE_TYPES = new Set([
  "string_content",
  "string_literal_content",
  "interpreted_string_literal_content",
  "raw_string_content",
  "raw_string_literal_content",
]);

/** @hime5 msch.banned-native-literals.delimiter-node-types */
const DELIMITER_NODE_TYPES = new Set([
  "interpolation_start",
  "interpolation_quote",
  "raw_string_start",
  "raw_string_end",
]);

/** @hime5 msch.banned-native-literals.simple-escapes */
const SIMPLE_ESCAPES = new Map<string, string>([
  [String.raw`\'`, "'"],
  [String.raw`\0`, "\0"],
  [String.raw`\a`, "\u0007"],
  [String.raw`\v`, "\v"],
  [String.raw`\e`, "\u001B"],
]);

const decodeJsonString = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.String));

const leadingCount = (raw: string, start: number, char: string): number => {
  let count = START;
  while (raw[start + count] === char) {
    count += STEP;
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
    return Option.some(CHARACTER_WIDTH);
  }
  if (Str.startsWith("br")(raw) || Str.startsWith("cr")(raw)) {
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
  return Option.some(Str.slice(quoteAt + QUOTE_WIDTH, raw.length - QUOTE_WIDTH - hashes)(raw));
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

const isOctalDigit = (char: string): boolean => char >= "0" && char <= "7";

const decodeGoOctalEscape = (raw: string): Option.Option<string> => {
  if (raw.length !== OCTAL_ESCAPE_WIDTH || !Str.startsWith("\\")(raw)) {
    return Option.none();
  }
  const digits = Str.slice(HEAD)(raw);
  for (const char of digits) {
    if (!isOctalDigit(char)) {
      return Option.none();
    }
  }
  const code = Number.parseInt(digits, OCTAL_RADIX);
  if (code > MAX_OCTAL_BYTE) {
    return Option.none();
  }
  return Option.some(String.fromCodePoint(code));
};

const decodeBracedBody = (body: string): string => {
  if (Str.startsWith("{")(body) && Str.endsWith("}")(body)) {
    const inner = Str.slice(QUOTE_WIDTH, body.length - QUOTE_WIDTH)(body);
    return Option.getOrElse(normalizeBracedUnicodeBody(inner), () => inner);
  }
  return pipe(body, Str.replaceAll("{", ""), Str.replaceAll("}", ""));
};

const decodeHexEscape = (raw: string): Option.Option<string> => {
  const prefix = Str.slice(START, DOUBLE_QUOTE_WIDTH)(raw);
  if (prefix !== String.raw`\x` && prefix !== String.raw`\u` && prefix !== String.raw`\U`) {
    return Option.none();
  }
  const digits = decodeBracedBody(Str.slice(DOUBLE_QUOTE_WIDTH)(raw));
  const code = Number.parseInt(digits, HEX_RADIX);
  if (Number.isNaN(code) || code < START || code > MAX_CODE_POINT) {
    return Option.none();
  }
  return Option.some(String.fromCodePoint(code));
};

const decodeNonJsonEscape = (raw: string, isGo: boolean): Option.Option<string> => {
  if (isGo) {
    return Option.orElse(decodeGoOctalEscape(raw), () => decodeHexEscape(raw));
  }
  return decodeHexEscape(raw);
};

const decodeEscapeSequence = (raw: string, isGo: boolean): string =>
  pipe(
    decodeJsonString(`"${raw}"`),
    Option.orElse(() => Option.fromNullishOr(SIMPLE_ESCAPES.get(raw))),
    Option.orElse(() => decodeNonJsonEscape(raw, isGo)),
    Option.getOrElse(() => Str.slice(HEAD)(raw)),
  );

const unquotePrefixedRustString = (raw: string): Option.Option<string> => {
  if (
    (Str.startsWith('b"')(raw) || Str.startsWith('c"')(raw)) &&
    raw.length >= TRIPLE_QUOTE_WIDTH &&
    Str.endsWith('"')(raw)
  ) {
    const quoted = Str.slice(HEAD)(raw);
    return Option.some(
      decodeJsonString(quoted).pipe(
        Option.getOrElse(() => Str.slice(QUOTE_WIDTH, quoted.length - QUOTE_WIDTH)(quoted)),
      ),
    );
  }
  return Option.none();
};

const unquote = (raw: string): string => {
  const special = pipe(
    unquoteVerbatim(raw),
    Option.orElse(() => unquoteCsharpRaw(raw)),
    Option.orElse(() => unquoteRustRaw(raw)),
    Option.orElse(() => unquotePrefixedRustString(raw)),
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

const isStringPartNode = (node: SyntaxNode): boolean =>
  CONTENT_NODE_TYPES.has(node.type) ||
  DELIMITER_NODE_TYPES.has(node.type) ||
  node.type === "escape_sequence" ||
  node.type === "interpolation";

const isMultilineRawDelimiter = (node: SyntaxNode): boolean =>
  (node.type === "raw_string_start" || node.type === "interpolation_quote") &&
  node.text.length >= TRIPLE_QUOTE_WIDTH;

const stringPartText = (
  child: SyntaxNode,
  verbatimInterpolated: boolean,
  placeholder: string,
): string => {
  if (CONTENT_NODE_TYPES.has(child.type)) {
    if (verbatimInterpolated) {
      return Str.replaceAll('""', '"')(child.text);
    }
    return child.text;
  }
  if (child.type === "escape_sequence") {
    return decodeEscapeSequence(child.text, child.tree.language.name === TREE_SITTER_GRAMMAR.go);
  }
  if (child.type === "interpolation") {
    return placeholder;
  }
  return "";
};

const isVerbatimInterpolatedNode = (children: readonly SyntaxNode[]): boolean =>
  pipe(
    children,
    Arr.some((child) => child.type === "interpolation_start" && Str.includes("@")(child.text)),
  );

/** @hime5 msch.banned-native-literals.rust-line-continuations */
const RUST_LINE_CONTINUATIONS = new Set(["\\\n", "\\\r"]);

/** @hime5 msch.banned-native-literals.rust-continuation-whitespace */
const RUST_CONTINUATION_WHITESPACE = new Set([" ", "\t", "\n", "\r"]);

const isRustLineContinuation = (child: SyntaxNode): boolean =>
  child.tree.language.name === TREE_SITTER_GRAMMAR.rust &&
  child.type === "escape_sequence" &&
  RUST_LINE_CONTINUATIONS.has(child.text);

const trimLeadingContinuationSpace = (text: string): string => {
  let index = START;
  while (
    index < text.length &&
    Option.exists(Str.charAt(index)(text), (ch) => RUST_CONTINUATION_WHITESPACE.has(ch))
  ) {
    index += STEP;
  }
  return Str.slice(index)(text);
};

/** @hime5 msch.banned-native-literals.string-part-step */
interface StringPartStep {
  readonly text: string;
  readonly skippingSpace: boolean;
}

const nextStringPart = (
  child: SyntaxNode,
  skippingSpace: boolean,
  config: { readonly verbatimInterpolated: boolean; readonly placeholder: string },
): StringPartStep => {
  if (isRustLineContinuation(child)) {
    return { text: "", skippingSpace: true };
  }
  if (skippingSpace && CONTENT_NODE_TYPES.has(child.type)) {
    const text = trimLeadingContinuationSpace(child.text);
    return { text, skippingSpace: text.length === START };
  }
  return {
    text: stringPartText(child, config.verbatimInterpolated, config.placeholder),
    skippingSpace: false,
  };
};

const joinStringParts = (
  children: readonly SyntaxNode[],
  verbatimInterpolated: boolean,
  placeholder: string,
): string => {
  const config = { verbatimInterpolated, placeholder };
  const parts: string[] = [];
  let skippingSpace = false;
  for (const child of children) {
    const { text, skippingSpace: nextSkipping } = nextStringPart(child, skippingSpace, config);
    parts.push(text);
    skippingSpace = nextSkipping;
  }
  return Arr.join(parts, "");
};

const findFirstStringLiteral = (root: SyntaxNode): Option.Option<SyntaxNode> => {
  if (root.type === "string_literal") {
    return Option.some(root);
  }
  for (const child of root.namedChildren) {
    if (child !== null) {
      const found = findFirstStringLiteral(child);
      if (Option.isSome(found)) {
        return found;
      }
    }
  }
  return Option.none();
};

const decodeNormalizedRustLiteral = (
  node: SyntaxNode,
  childrenOf: (target: SyntaxNode) => readonly SyntaxNode[],
  placeholder: string,
): Option.Option<string> => {
  const normalized = normalizeRustUnicodeEscapes(node.text);
  if (normalized === node.text) {
    return Option.none();
  }
  return readTree({
    language: node.tree.language,
    source: `fn _f() { let _ = ${normalized}; }`,
    read: (root) =>
      Option.map(findFirstStringLiteral(root), (reparsed) => {
        const reparsedChildren = childrenOf(reparsed);
        if (!pipe(reparsedChildren, Arr.some(isStringPartNode))) {
          return unquote(reparsed.text);
        }
        return joinStringParts(reparsedChildren, false, placeholder);
      }),
  }).pipe(Option.flatten);
};

const decodeRustErrorIfPresent = (
  node: SyntaxNode,
  children: readonly SyntaxNode[],
  config: {
    readonly childrenOf: (target: SyntaxNode) => readonly SyntaxNode[];
    readonly placeholder: string;
  },
): Option.Option<string> => {
  if (
    node.tree.language.name !== TREE_SITTER_GRAMMAR.rust ||
    !pipe(
      children,
      Arr.some((child) => child.type === "ERROR"),
    )
  ) {
    return Option.none();
  }
  return decodeNormalizedRustLiteral(node, config.childrenOf, config.placeholder);
};

const decodeStringChildren = (
  node: SyntaxNode,
  children: readonly SyntaxNode[],
  placeholder: string,
): string => {
  if (!pipe(children, Arr.some(isStringPartNode))) {
    return unquote(node.text);
  }
  const joined = joinStringParts(children, isVerbatimInterpolatedNode(children), placeholder);
  if (pipe(children, Arr.some(isMultilineRawDelimiter))) {
    return trimRawMultiline(joined);
  }
  return joined;
};

export const decodeStringNode = (
  node: SyntaxNode,
  childrenOf: (target: SyntaxNode) => readonly SyntaxNode[],
  placeholder: string,
): Option.Option<string> => {
  if (!STRING_NODE_TYPES.has(node.type)) {
    return Option.none();
  }
  const children = childrenOf(node);
  return Option.some(
    decodeRustErrorIfPresent(node, children, { childrenOf, placeholder }).pipe(
      Option.getOrElse(() => decodeStringChildren(node, children, placeholder)),
    ),
  );
};
