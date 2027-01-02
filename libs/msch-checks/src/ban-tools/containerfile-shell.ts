import { parseNormalizedShellSafely } from "@r_masseater/msch-workspace/shell-launches";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import { forEachChild } from "unbash";
import type { SyntaxNode as ShellNode } from "unbash";

/** @hime5 msch.containerfile-shell.start */
const START = 0;

/** @hime5 msch.containerfile-shell.step */
const STEP = 1;

/** @hime5 msch.containerfile-shell.head */
const HEAD = 1;

/** @hime5 msch.containerfile-shell.escape-input */
export interface EscapeText {
  readonly text: string;
  readonly escapeChar: string;
}

/** @hime5 msch.containerfile-shell.line */
interface RawLine {
  readonly start: number;
  readonly body: string;
  readonly eol: string;
}

/** @hime5 msch.containerfile-shell.heredoc-marker */
interface HeredocMarker {
  readonly delim: string;
  readonly stripTabs: boolean;
}

/** @hime5 msch.containerfile-shell.preprocessed */
export interface PreprocessedShell {
  readonly text: string;
  readonly toRawOffset: (offset: number) => number;
}

const rawLineAt = (text: string, cursor: number): RawLine => {
  const nl = Str.indexOf("\n")(Str.slice(cursor)(text));
  if (Option.isNone(nl)) {
    return { start: cursor, body: Str.slice(cursor)(text), eol: "" };
  }
  const end = cursor + nl.value;
  let bodyEnd = end;
  if (end > cursor && text[end - STEP] === "\r") {
    bodyEnd = end - STEP;
  }
  return {
    start: cursor,
    body: Str.slice(cursor, bodyEnd)(text),
    eol: Str.slice(bodyEnd, end + STEP)(text),
  };
};

const splitRawLines = (text: string): readonly RawLine[] => {
  const lines: RawLine[] = [];
  let cursor = START;
  while (cursor < text.length) {
    const line = rawLineAt(text, cursor);
    lines.push(line);
    cursor += line.body.length + line.eol.length;
  }
  return lines;
};

const trimLeadingTabs = (line: string): string => {
  let cursor = START;
  while (line[cursor] === "\t") {
    cursor += STEP;
  }
  return Str.slice(cursor)(line);
};

const heredocMarkersIn = (logicalHeader: string): readonly HeredocMarker[] =>
  pipe(
    parseNormalizedShellSafely(`${logicalHeader}\n`),
    Option.match({
      onNone: (): readonly HeredocMarker[] => [],
      onSome: ({ script }) => {
        const markers: HeredocMarker[] = [];
        const visit = (node: ShellNode): void => {
          if (node.type === "HereDoc") {
            const delim = Option.map(Option.fromNullishOr(node.delimiter), ({ value }) => value);
            if (Option.isSome(delim)) {
              markers.push({ delim: delim.value, stripTabs: node.operator === "<<-" });
            }
          }
          forEachChild(node, visit);
        };
        visit(script);
        return markers;
      },
    }),
  );

const matchesClosingDelimiter = (body: string, marker: HeredocMarker): boolean => {
  if (marker.stripTabs) {
    return trimLeadingTabs(body) === marker.delim;
  }
  return body === marker.delim;
};

/** @hime5 msch.containerfile-shell.step-state */
interface StepState {
  readonly chunks: readonly string[];
  readonly offsets: readonly number[];
  readonly logicalHeader: string;
  readonly pending: readonly HeredocMarker[];
}

const offsetsFor = (rawStart: number, length: number): readonly number[] => {
  if (length <= START) {
    return [];
  }
  return Arr.makeBy(length, (index) => rawStart + index);
};

const appendLine = (
  state: StepState,
  line: RawLine,
  nextPending: readonly HeredocMarker[],
): StepState => ({
  chunks: [...state.chunks, line.body, line.eol],
  offsets: [...state.offsets, ...offsetsFor(line.start, line.body.length + line.eol.length)],
  logicalHeader: "",
  pending: nextPending,
});

const stepHeredocLine = (state: StepState, line: RawLine, front: HeredocMarker): StepState => {
  let nextPending = state.pending;
  if (matchesClosingDelimiter(line.body, front)) {
    nextPending = Arr.drop(state.pending, HEAD);
  }
  return appendLine(state, line, nextPending);
};

const stepHeaderLine = (state: StepState, line: RawLine, escapeChar: string): StepState => {
  if (Str.startsWith("#")(Str.trimStart(line.body))) {
    return state;
  }
  if (Str.isNonEmpty(line.eol) && Str.endsWith(escapeChar)(line.body)) {
    const trimmed = Str.slice(START, line.body.length - escapeChar.length)(line.body);
    return {
      ...state,
      chunks: [...state.chunks, trimmed],
      offsets: [...state.offsets, ...offsetsFor(line.start, trimmed.length)],
      logicalHeader: `${state.logicalHeader}${trimmed}`,
    };
  }
  return appendLine(state, line, heredocMarkersIn(`${state.logicalHeader}${line.body}`));
};

const stepLine =
  (escapeChar: string) =>
  (state: StepState, line: RawLine): StepState =>
    Option.match(Arr.head(state.pending), {
      onNone: () => stepHeaderLine(state, line, escapeChar),
      onSome: (front) => stepHeredocLine(state, line, front),
    });

export const preprocessDockerShell = ({ text, escapeChar }: EscapeText): PreprocessedShell => {
  const advance = stepLine(escapeChar);
  let state: StepState = { chunks: [], offsets: [], logicalHeader: "", pending: [] };
  for (const line of splitRawLines(text)) {
    state = advance(state, line);
  }
  const offsets = [...state.offsets, text.length];
  return {
    text: Arr.join(state.chunks, ""),
    toRawOffset: (offset: number) => Option.getOrElse(Arr.get(offsets, offset), () => text.length),
  };
};
