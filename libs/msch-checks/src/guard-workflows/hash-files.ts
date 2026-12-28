import { indexFrom } from "@r_masseater/msch-workspace/text-position";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import type { Located } from "./yaml.ts";

/** @hime5 msch.hash-files.start */
const START = 0;

/** @hime5 msch.hash-files.step-one */
const STEP = 1;

/** @hime5 msch.hash-files.hash-files-name */
const HASH_FILES_NAME = "hashfiles";

/** @hime5 msch.hash-files.format-name */
const FORMAT_NAME = "format";

/** @hime5 msch.hash-files.expression-open */
const EXPRESSION_OPEN = "${{";

/** @hime5 msch.hash-files.expression-close */
const EXPRESSION_CLOSE = "}}";

/** @hime5 msch.hash-files.whitespace */
const WHITESPACE = new Set([" ", "\t", "\r", "\n"]);

/** @hime5 msch.hash-files.word-chars */
const WORD_CHARS = new Set(
  Str.split("")("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_"),
);

/** @hime5 msch.hash-files.expr-token */
type ExprToken =
  | { readonly kind: "ident"; readonly lower: string }
  | { readonly kind: "string"; readonly text: string }
  | { readonly kind: "lparen" }
  | { readonly kind: "rparen" }
  | { readonly kind: "comma" }
  | { readonly kind: "dot" }
  | { readonly kind: "other" };

/** @hime5 msch.hash-files.string-step */
type StringStep =
  | { readonly kind: "continue"; readonly emitted: string; readonly next: number }
  | { readonly kind: "done"; readonly next: number };

const nextStringStep = (text: string, cursor: number): StringStep => {
  const ch = text[cursor] ?? "";
  if (ch === "'" && text[cursor + STEP] === "'") {
    return { kind: "continue", emitted: "'", next: cursor + STEP + STEP };
  }
  if (ch === "'") {
    return { kind: "done", next: cursor + STEP };
  }
  return { kind: "continue", emitted: ch, next: cursor + STEP };
};

const scanStringToken = (
  text: string,
  from: number,
): Option.Option<{ readonly token: ExprToken; readonly next: number }> => {
  let cursor = from + STEP;
  let value = "";
  while (cursor < text.length) {
    const step = nextStringStep(text, cursor);
    if (step.kind === "done") {
      return Option.some({ token: { kind: "string", text: value }, next: step.next });
    }
    value = `${value}${step.emitted}`;
    cursor = step.next;
  }
  return Option.none();
};

const scanIdentToken = (
  text: string,
  from: number,
): { readonly token: ExprToken; readonly next: number } => {
  let cursor = from;
  while (cursor < text.length && WORD_CHARS.has(text[cursor] ?? "")) {
    cursor += STEP;
  }
  return {
    token: { kind: "ident", lower: Str.toLowerCase(Str.slice(from, cursor)(text)) },
    next: cursor,
  };
};

/** @hime5 msch.hash-files.punctuation-tokens */
const PUNCTUATION_TOKENS = new Map<string, ExprToken>([
  ["(", { kind: "lparen" }],
  [")", { kind: "rparen" }],
  [",", { kind: "comma" }],
  [".", { kind: "dot" }],
]);

const nextExprToken = (
  text: string,
  cursor: number,
): Option.Option<{ readonly token: ExprToken; readonly next: number }> => {
  const ch = text[cursor] ?? "";
  if (ch === "'") {
    return scanStringToken(text, cursor);
  }
  const punct = Option.fromUndefinedOr(PUNCTUATION_TOKENS.get(ch));
  if (Option.isSome(punct)) {
    return Option.some({ token: punct.value, next: cursor + STEP });
  }
  if (WORD_CHARS.has(ch)) {
    return Option.some(scanIdentToken(text, cursor));
  }
  return Option.some({ token: { kind: "other" }, next: cursor + STEP });
};

const skipExprWhitespace = (text: string, from: number): number => {
  let cursor = from;
  while (cursor < text.length && WHITESPACE.has(text[cursor] ?? "")) {
    cursor += STEP;
  }
  return cursor;
};

const tokenizeExpression = (text: string): readonly ExprToken[] => {
  const tokens: ExprToken[] = [];
  let cursor = skipExprWhitespace(text, START);
  while (cursor < text.length) {
    const next = nextExprToken(text, cursor);
    if (Option.isNone(next)) {
      return tokens;
    }
    tokens.push(next.value.token);
    cursor = skipExprWhitespace(text, next.value.next);
  }
  return tokens;
};

const parenDepthDelta = (token: ExprToken): number => {
  if (token.kind === "lparen") {
    return STEP;
  }
  if (token.kind === "rparen") {
    return -STEP;
  }
  return START;
};

const matchingCloseIndex = (
  tokens: readonly ExprToken[],
  openArgIndex: number,
): Option.Option<number> => {
  let depth = STEP;
  for (let index = openArgIndex; index < tokens.length; index += STEP) {
    const token = Arr.get(tokens, index);
    if (Option.isNone(token)) {
      return Option.none();
    }
    depth += parenDepthDelta(token.value);
    if (depth === START) {
      return Option.some(index);
    }
  }
  return Option.none();
};

/** @hime5 msch.hash-files.raw-arg-state */
interface RawArgState {
  readonly groups: readonly (readonly ExprToken[])[];
  readonly current: readonly ExprToken[];
  readonly depth: number;
}

const nextRawArgState = (state: RawArgState, token: ExprToken): RawArgState => {
  if (token.kind === "lparen") {
    return { ...state, depth: state.depth + STEP, current: [...state.current, token] };
  }
  if (token.kind === "rparen") {
    const depth = state.depth - STEP;
    if (depth === START) {
      return { depth, groups: [...state.groups, state.current], current: [] };
    }
    return { ...state, depth, current: [...state.current, token] };
  }
  if (token.kind === "comma" && state.depth === STEP) {
    return { ...state, groups: [...state.groups, state.current], current: [] };
  }
  return { ...state, current: [...state.current, token] };
};

const topLevelArgGroups = (
  tokens: readonly ExprToken[],
  openArgIndex: number,
): readonly (readonly ExprToken[])[] => {
  let state: RawArgState = { groups: [], current: [], depth: STEP };
  for (let index = openArgIndex; index < tokens.length && state.depth > START; index += STEP) {
    const token = Arr.get(tokens, index);
    if (Option.isNone(token)) {
      return state.groups;
    }
    state = nextRawArgState(state, token.value);
  }
  return state.groups;
};

const isAsciiDigit = (ch: string): boolean => ch >= "0" && ch <= "9";

const readPlaceholder = (
  template: string,
  openIndex: number,
  values: readonly string[],
): Option.Option<{ readonly value: string; readonly next: number }> => {
  let cursor = openIndex + STEP;
  while (cursor < template.length && isAsciiDigit(template[cursor] ?? "")) {
    cursor += STEP;
  }
  if (cursor === openIndex + STEP || template[cursor] !== "}") {
    return Option.none();
  }
  const index = Number(Str.slice(openIndex + STEP, cursor)(template));
  return Option.some({ value: values[index] ?? "", next: cursor + STEP });
};

const formatStep = (
  template: string,
  cursor: number,
  values: readonly string[],
): { readonly emitted: string; readonly next: number } => {
  const ch = template[cursor] ?? "";
  const next = template[cursor + STEP];
  if ((ch === "{" && next === "{") || (ch === "}" && next === "}")) {
    return { emitted: ch, next: cursor + STEP + STEP };
  }
  if (ch === "{") {
    return Option.match(readPlaceholder(template, cursor, values), {
      onNone: () => ({ emitted: ch, next: cursor + STEP }),
      onSome: ({ value, next: end }) => ({ emitted: value, next: end }),
    });
  }
  return { emitted: ch, next: cursor + STEP };
};

const substituteFormatArgs = (template: string, values: readonly string[]): string => {
  let out = "";
  let cursor = START;
  while (cursor < template.length) {
    const step = formatStep(template, cursor, values);
    out = `${out}${step.emitted}`;
    cursor = step.next;
  }
  return out;
};

const plainStringArg = (argTokens: readonly ExprToken[]): Option.Option<string> => {
  const only = Arr.head(argTokens);
  if (argTokens.length === STEP && Option.isSome(only) && only.value.kind === "string") {
    return Option.some(only.value.text);
  }
  return Option.none();
};

const isParenthesizedGroup = (argTokens: readonly ExprToken[]): boolean =>
  Option.exists(Arr.head(argTokens), (token) => token.kind === "lparen") &&
  Option.contains(matchingCloseIndex(argTokens, STEP), argTokens.length - STEP);

const isFormatCallTokens = (argTokens: readonly ExprToken[]): boolean => {
  const callee = Arr.head(argTokens);
  const open = Arr.get(argTokens, STEP);
  return (
    Option.exists(callee, (token) => token.kind === "ident" && token.lower === FORMAT_NAME) &&
    Option.exists(open, (token) => token.kind === "lparen") &&
    Option.contains(matchingCloseIndex(argTokens, STEP + STEP), argTokens.length - STEP)
  );
};

const unwrapParenthesized = (argTokens: readonly ExprToken[]): readonly ExprToken[] =>
  pipe(argTokens, Arr.drop(STEP), Arr.dropRight(STEP));

const formatArgFrom = (
  argTokens: readonly ExprToken[],
  recurse: (tokens: readonly ExprToken[]) => Option.Option<string>,
): Option.Option<string> => {
  if (!isFormatCallTokens(argTokens)) {
    return Option.none();
  }
  const groups = topLevelArgGroups(argTokens, STEP + STEP);
  const literals = pipe(groups, Arr.map(recurse), Arr.getSomes);
  if (literals.length !== groups.length) {
    return Option.none();
  }
  return Arr.head(literals).pipe(
    Option.map((template) => substituteFormatArgs(template, Arr.drop(literals, STEP))),
  );
};

const literalArgFrom = (argTokens: readonly ExprToken[]): Option.Option<string> => {
  if (isParenthesizedGroup(argTokens)) {
    return literalArgFrom(unwrapParenthesized(argTokens));
  }
  return plainStringArg(argTokens).pipe(
    Option.orElse(() => formatArgFrom(argTokens, literalArgFrom)),
  );
};

const directStringArgsOf = (
  tokens: readonly ExprToken[],
  openArgIndex: number,
): readonly string[] =>
  pipe(topLevelArgGroups(tokens, openArgIndex), Arr.map(literalArgFrom), Arr.getSomes);

const isHashFilesCall = (tokens: readonly ExprToken[], index: number): boolean => {
  const current = Arr.get(tokens, index);
  const next = Arr.get(tokens, index + STEP);
  const prev = Arr.get(tokens, index - STEP);
  return (
    Option.exists(current, (token) => token.kind === "ident" && token.lower === HASH_FILES_NAME) &&
    Option.exists(next, (token) => token.kind === "lparen") &&
    !Option.exists(prev, (token) => token.kind === "dot")
  );
};

const nextExpressionCursor = (
  text: string,
  cursor: number,
  inQuote: boolean,
): { readonly cursor: number; readonly inQuote: boolean; readonly closed: boolean } => {
  const ch = text[cursor];
  if (inQuote && ch === "'" && text[cursor + STEP] === "'") {
    return { cursor: cursor + STEP + STEP, inQuote, closed: false };
  }
  if (ch === "'") {
    return { cursor: cursor + STEP, inQuote: !inQuote, closed: false };
  }
  if (!inQuote && Str.startsWith(EXPRESSION_CLOSE)(Str.slice(cursor)(text))) {
    return { cursor, inQuote, closed: true };
  }
  return { cursor: cursor + STEP, inQuote, closed: false };
};

const expressionEndOf = (text: string, from: number): Option.Option<number> => {
  let state = { cursor: from, inQuote: false, closed: false };
  while (state.cursor < text.length) {
    state = nextExpressionCursor(text, state.cursor, state.inQuote);
    if (state.closed) {
      return Option.some(state.cursor);
    }
  }
  return Option.none();
};

const nextExpressionSpan = (
  text: string,
  cursor: number,
): Option.Option<{ readonly span: string; readonly next: number }> => {
  const openAt = indexFrom(text, EXPRESSION_OPEN, cursor);
  if (Option.isNone(openAt)) {
    return Option.none();
  }
  const bodyStart = openAt.value + EXPRESSION_OPEN.length;
  return Option.map(expressionEndOf(text, bodyStart), (closeAt) => ({
    span: Str.slice(bodyStart, closeAt)(text),
    next: closeAt + EXPRESSION_CLOSE.length,
  }));
};

const expressionSpansIn = (text: string): readonly string[] => {
  const spans: string[] = [];
  let cursor = START;
  while (cursor < text.length) {
    const found = nextExpressionSpan(text, cursor);
    if (Option.isNone(found)) {
      return spans;
    }
    spans.push(found.value.span);
    cursor = found.value.next;
  }
  return spans;
};

export const hashFilesInExpression = (expression: string, located: Located): readonly Located[] => {
  const tokens = tokenizeExpression(expression);
  return pipe(
    tokens,
    Arr.flatMap((token, index) => {
      if (token.kind !== "ident" || !isHashFilesCall(tokens, index)) {
        return [];
      }
      return pipe(
        directStringArgsOf(tokens, index + STEP + STEP),
        Arr.map((text): Located => ({ text, line: located.line, column: located.column })),
      );
    }),
  );
};

/** @hime5 msch.hash-files.strip-state */
interface StripState {
  readonly cursor: number;
  readonly inQuote: boolean;
  readonly emitted: string;
}

const stripExpressionAt = (text: string, cursor: number): StripState => {
  const closeAt = expressionEndOf(text, cursor + EXPRESSION_OPEN.length);
  if (Option.isNone(closeAt)) {
    return { cursor: text.length, inQuote: false, emitted: "" };
  }
  return { cursor: closeAt.value + EXPRESSION_CLOSE.length, inQuote: false, emitted: "0" };
};

const stripStep = (text: string, state: StripState): StripState => {
  const ch = text[state.cursor] ?? "";
  if (state.inQuote && ch === "'" && text[state.cursor + STEP] === "'") {
    return { ...state, cursor: state.cursor + STEP + STEP, emitted: "''" };
  }
  if (ch === "'") {
    return { ...state, cursor: state.cursor + STEP, inQuote: !state.inQuote, emitted: "'" };
  }
  if (!state.inQuote && Str.startsWith(EXPRESSION_OPEN)(Str.slice(state.cursor)(text))) {
    return stripExpressionAt(text, state.cursor);
  }
  return { ...state, cursor: state.cursor + STEP, emitted: ch };
};

export const stripExpressionSpans = (text: string): string => {
  let out = "";
  let state: StripState = { cursor: START, inQuote: false, emitted: "" };
  while (state.cursor < text.length) {
    state = stripStep(text, state);
    out = `${out}${state.emitted}`;
  }
  return out;
};

export const hashFileQuotedIn = (located: Located): readonly Located[] =>
  pipe(
    expressionSpansIn(located.text),
    Arr.flatMap((expression) => hashFilesInExpression(expression, located)),
  );
