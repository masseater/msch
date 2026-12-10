import { Array as Arr, Option, String as Str, pipe } from "effect";

import { charAtOrEmpty, indexFrom } from "#/text-position.ts";

/** @hime5 msch.command-words.quote */
const QUOTE = '""';

/** @hime5 msch.command-words.start */
const START = 0;

/** @hime5 msch.command-words.step */
const STEP = 1;

/** @hime5 msch.command-words.escape-step */
const ESCAPE_STEP = 2;

/** @hime5 msch.command-words.expr-open */
const EXPR_OPEN = "${{";

/** @hime5 msch.command-words.expr-close */
const EXPR_CLOSE = "}}";

/** @hime5 msch.command-words.double-separators */
const DOUBLE_SEPARATORS: readonly string[] = ["&&", "||", "$("];

/** @hime5 msch.command-words.single-separators */
const SINGLE_SEPARATORS = new Set([";", "|", "\n", "`"]);

/** @hime5 msch.command-words.scan-step */
interface ScanStep {
  readonly kind: "quote" | "flush" | "char";
  readonly text: string;
  readonly next: number;
}

/** @hime5 msch.command-words.command-words */
export type CommandWords = Arr.NonEmptyReadonlyArray<string>;

const isIdentStart = (char: string): boolean =>
  (char >= "a" && char <= "z") || (char >= "A" && char <= "Z") || char === "_";

const isIdentChar = (char: string): boolean => isIdentStart(char) || (char >= "0" && char <= "9");

const isAssignment = (word: string): boolean =>
  pipe(
    word,
    Str.indexOf("="),
    Option.match({
      onNone: () => false,
      onSome: (eq) => {
        const chars = Arr.fromIterable(Str.slice(START, eq)(word));
        if (!Arr.isReadonlyArrayNonEmpty(chars)) {
          return false;
        }
        const [first, ...rest] = chars;
        return isIdentStart(first) && pipe(rest, Arr.every(isIdentChar));
      },
    }),
  );

const escapeStep = (text: string, end: number): number => {
  if (charAtOrEmpty(text, end) === "\\" && end + STEP < text.length) {
    return ESCAPE_STEP;
  }
  return STEP;
};

const tryDoubleQuote = (text: string, index: number): Option.Option<number> => {
  if (charAtOrEmpty(text, index) !== '"') {
    return Option.none();
  }
  let end = index + STEP;
  while (end < text.length && charAtOrEmpty(text, end) !== '"') {
    end += escapeStep(text, end);
  }
  if (end < text.length) {
    return Option.some(end + STEP);
  }
  return Option.none();
};

const tryQuoteOrExpr = (text: string, index: number): Option.Option<number> => {
  if (Str.startsWith(EXPR_OPEN, index)(text)) {
    return pipe(
      indexFrom(text, EXPR_CLOSE, index + EXPR_OPEN.length),
      Option.map((close) => close + EXPR_CLOSE.length),
    );
  }
  if (charAtOrEmpty(text, index) === "'") {
    return pipe(
      indexFrom(text, "'", index + STEP),
      Option.map((end) => end + STEP),
    );
  }
  return tryDoubleQuote(text, index);
};

const trySeparator = (text: string, index: number): Option.Option<number> => {
  const doubled = Arr.findFirst(DOUBLE_SEPARATORS, (sep) => Str.startsWith(sep, index)(text));
  if (Option.isSome(doubled)) {
    return Option.some(index + doubled.value.length);
  }
  if (SINGLE_SEPARATORS.has(charAtOrEmpty(text, index))) {
    return Option.some(index + STEP);
  }
  return Option.none();
};

const nextScanStep = (text: string, index: number): ScanStep => {
  const quoted = tryQuoteOrExpr(text, index);
  if (Option.isSome(quoted)) {
    return { kind: "quote", text: QUOTE, next: quoted.value };
  }
  const sep = trySeparator(text, index);
  if (Option.isSome(sep)) {
    return { kind: "flush", text: "", next: sep.value };
  }
  return { kind: "char", text: charAtOrEmpty(text, index), next: index + STEP };
};

/** @hime5 msch.command-words.scan-state */
interface ScanState {
  readonly segments: readonly string[];
  readonly current: string;
}

const applyStep = (state: ScanState, step: ScanStep): ScanState => {
  if (step.kind === "flush") {
    return { segments: [...state.segments, state.current], current: "" };
  }
  return { segments: state.segments, current: `${state.current}${step.text}` };
};

const scanSegments = (text: string): readonly string[] => {
  let state: ScanState = { segments: [], current: "" };
  let index = START;
  while (index < text.length) {
    const step = nextScanStep(text, index);
    state = applyStep(state, step);
    index = step.next;
  }
  return [...state.segments, state.current];
};

const stripQuotedAndSplit = (input: string): readonly string[] =>
  scanSegments(Str.replaceAll("\\\n", " ")(input));

const splitWords = (segment: string): readonly string[] =>
  pipe(
    segment,
    Str.replaceAll("\t", " "),
    Str.replaceAll("\r", " "),
    Str.replaceAll("\n", " "),
    Str.split(" "),
    Arr.filter(Str.isNonEmpty),
  );

const wordsOf = (segment: string): readonly string[] =>
  pipe(splitWords(segment), Arr.dropWhile(isAssignment));

export const simpleCommands = (text: string): readonly CommandWords[] =>
  pipe(stripQuotedAndSplit(text), Arr.map(wordsOf), Arr.filter(Arr.isReadonlyArrayNonEmpty));
