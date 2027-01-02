import { DockerfileParser } from "dockerfile-ast";
import { Array as Arr, Option, Schema, String as Str, pipe } from "effect";

import { argvMatchesAt, rawShellMatches } from "./banned-matchers.ts";
import type { BannedMatcher, CommandMatch } from "./banned-matchers.ts";
import { preprocessDockerShell } from "./containerfile-shell.ts";
import type { EscapeText } from "./containerfile-shell.ts";

/** @hime5 msch.banned-containerfile.start */
const START = 0;

/** @hime5 msch.banned-containerfile.step */
const STEP = 1;

/** @hime5 msch.banned-containerfile.double-quote-width */
const DOUBLE_QUOTE_WIDTH = 2;

/** @hime5 msch.banned-containerfile.triple-width */
const TRIPLE_WIDTH = 3;

/** @hime5 msch.banned-containerfile.whitespace */
const WHITESPACE = new Set([" ", "\t", "\r", "\n"]);

const decodeExecForm = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.NonEmptyArray(Schema.String)),
);

const lineOffsetOf = (source: string, lineStart: number): number => {
  let offset = START;
  for (const line of Arr.take(Str.split("\n")(source), lineStart)) {
    offset += line.length + STEP;
  }
  return offset;
};

const continuationWidthAt = ({ text, escapeChar }: EscapeText, cursor: number): number => {
  if (text[cursor] !== escapeChar) {
    return START;
  }
  if (text[cursor + STEP] === "\n") {
    return DOUBLE_QUOTE_WIDTH;
  }
  if (text[cursor + STEP] === "\r" && text[cursor + DOUBLE_QUOTE_WIDTH] === "\n") {
    return TRIPLE_WIDTH;
  }
  return START;
};

const commentLineEnd = (text: string, from: number): number => {
  let index = from;
  while (index < text.length && text[index] !== "\n") {
    index += STEP;
  }
  if (text[index] === "\n") {
    return index + STEP;
  }
  return index;
};

const dockerfileCommentLineWidth = (text: string, cursor: number): number => {
  if (cursor !== START && text[cursor - STEP] !== "\n") {
    return START;
  }
  let index = cursor;
  while (text[index] === " " || text[index] === "\t") {
    index += STEP;
  }
  if (text[index] !== "#") {
    return START;
  }
  return commentLineEnd(text, index) - cursor;
};

const skipWhitespace = (input: EscapeText, from: number): number => {
  let cursor = from;
  while (cursor < input.text.length) {
    const continuation = continuationWidthAt(input, cursor);
    const comment = dockerfileCommentLineWidth(input.text, cursor);
    if (continuation > START) {
      cursor += continuation;
    } else if (comment > START) {
      cursor += comment;
    } else if (WHITESPACE.has(input.text[cursor] ?? "")) {
      cursor += STEP;
    } else {
      break;
    }
  }
  return cursor;
};

/** @hime5 msch.banned-containerfile.open-quote */
type OpenQuote = "" | "'" | '"';

/** @hime5 msch.banned-containerfile.flag-scan-state */
interface FlagScanState {
  readonly cursor: number;
  readonly quote: OpenQuote;
  readonly done: boolean;
}

const escapeAdvanceWidth = (input: EscapeText, cursor: number): number => {
  const continuation = continuationWidthAt(input, cursor);
  if (continuation > START) {
    return continuation;
  }
  return DOUBLE_QUOTE_WIDTH;
};

const quotedFlagState = (input: EscapeText, state: FlagScanState): FlagScanState => {
  const ch = input.text[state.cursor] ?? "";
  if (state.quote === '"' && ch === input.escapeChar) {
    return { ...state, cursor: state.cursor + escapeAdvanceWidth(input, state.cursor) };
  }
  if (ch === state.quote) {
    return { ...state, cursor: state.cursor + STEP, quote: "" };
  }
  return { ...state, cursor: state.cursor + STEP };
};

const unquotedFlagState = (input: EscapeText, state: FlagScanState): FlagScanState => {
  const ch = input.text[state.cursor] ?? "";
  if (ch === input.escapeChar) {
    return { ...state, cursor: state.cursor + escapeAdvanceWidth(input, state.cursor) };
  }
  if (ch === "'" || ch === '"') {
    return { ...state, cursor: state.cursor + STEP, quote: ch };
  }
  if (WHITESPACE.has(ch)) {
    return { ...state, done: true };
  }
  return { ...state, cursor: state.cursor + STEP };
};

const nextFlagScanState = (input: EscapeText, state: FlagScanState): FlagScanState => {
  if (state.quote !== "") {
    return quotedFlagState(input, state);
  }
  return unquotedFlagState(input, state);
};

const advanceFlagToken = (input: EscapeText, from: number): number => {
  let state: FlagScanState = { cursor: from, quote: "", done: false };
  while (state.cursor < input.text.length && !state.done) {
    state = nextFlagScanState(input, state);
  }
  return state.cursor;
};

const stripBuildkitFlags = (
  input: EscapeText,
): { readonly text: string; readonly offset: number } => {
  let cursor = skipWhitespace(input, START);
  while (Str.startsWith("--")(Str.slice(cursor)(input.text))) {
    cursor = skipWhitespace(input, advanceFlagToken(input, cursor));
  }
  return { text: Str.slice(cursor)(input.text), offset: cursor };
};

type DockerInstruction = ReturnType<
  ReturnType<typeof DockerfileParser.parse>["getInstructions"]
>[number];

const runArgumentsOf = (
  { text: source, escapeChar }: EscapeText,
  instruction: DockerInstruction,
): { readonly text: string; readonly offset: number } => {
  const { start, end } = instruction.getRange();
  const rawStart = lineOffsetOf(source, start.line) + start.character;
  const rawEnd = lineOffsetOf(source, end.line) + end.character;
  const full = Str.slice(rawStart, rawEnd)(source);
  const afterKeyword = skipWhitespace({ text: full, escapeChar }, instruction.getKeyword().length);
  return { text: Str.slice(afterKeyword)(full), offset: rawStart + afterKeyword };
};

const isDockerfileCommentLine = (line: string): boolean => Str.startsWith("#")(Str.trimStart(line));

const stripDockerfileCommentLines = (text: string): string =>
  pipe(
    Str.split("\n")(text),
    Arr.filter((line) => !isDockerfileCommentLine(line)),
    Arr.join("\n"),
  );

const joinLineContinuations = ({ text, escapeChar }: EscapeText): string =>
  pipe(text, Str.replaceAll(`${escapeChar}\r\n`, ""), Str.replaceAll(`${escapeChar}\n`, ""));

const runMatchesIn = (
  input: EscapeText,
  baseOffset: number,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const stripped = stripBuildkitFlags(input);
  const startOffset = baseOffset + stripped.offset;
  const strippedInput: EscapeText = { text: stripped.text, escapeChar: input.escapeChar };
  const execText = joinLineContinuations({
    text: stripDockerfileCommentLines(stripped.text),
    escapeChar: input.escapeChar,
  });
  const execForm = decodeExecForm(Str.trim(execText));
  if (Option.isSome(execForm)) {
    return argvMatchesAt(execForm.value, startOffset, matcher);
  }
  const preprocessed = preprocessDockerShell(strippedInput);
  return pipe(
    rawShellMatches(preprocessed.text, START, matcher),
    Arr.map(({ index, command }): CommandMatch => ({
      index: startOffset + preprocessed.toRawOffset(index),
      command,
    })),
  );
};

const hasTriggerInstruction = (
  value: DockerInstruction,
): value is DockerInstruction & {
  readonly getTriggerInstruction: () => DockerInstruction | null;
} => "getTriggerInstruction" in value && typeof value.getTriggerInstruction === "function";

const unwrapOnbuild = (instruction: DockerInstruction): DockerInstruction => {
  if (
    Str.toUpperCase(instruction.getKeyword()) === "ONBUILD" &&
    hasTriggerInstruction(instruction)
  ) {
    const trigger = instruction.getTriggerInstruction();
    if (trigger !== null) {
      return unwrapOnbuild(trigger);
    }
  }
  return instruction;
};

export const containerfileMatches = (
  source: string,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const dockerfile = DockerfileParser.parse(source);
  const escapeChar = dockerfile.getEscapeCharacter();
  const sourceInput: EscapeText = { text: source, escapeChar };
  return pipe(
    dockerfile.getInstructions(),
    Arr.map(unwrapOnbuild),
    Arr.filter((instruction) => Str.toUpperCase(instruction.getKeyword()) === "RUN"),
    Arr.flatMap((instruction) => {
      const { text, offset } = runArgumentsOf(sourceInput, instruction);
      return runMatchesIn({ text, escapeChar }, offset, matcher);
    }),
  );
};
