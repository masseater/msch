import {
  commandAcceptsShellHeredoc,
  commandWordsOf,
  shellScriptOf,
  unwrapWrapperWords,
} from "@r_masseater/msch-workspace/shell-launches";
import { baseName } from "@r_masseater/quinvaro";
import { DockerfileParser } from "dockerfile-ast";
import { Array as Arr, Option, Schema, String as Str, pipe } from "effect";
import { forEachChild, parse as parseShell } from "unbash";
import type { Command, SyntaxNode as ShellNode } from "unbash";

import { argvMatchesAt, shellLaunchMatches } from "./banned-matchers.ts";
import type { BannedMatcher, CommandMatch } from "./banned-matchers.ts";

/** @hime5 msch.banned-containerfile.start */
const START = 0;

/** @hime5 msch.banned-containerfile.next */
const NEXT = 1;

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
    offset += line.length + NEXT;
  }
  return offset;
};

const continuationWidthAt = (text: string, cursor: number): number => {
  if (text[cursor] !== "\\") {
    return START;
  }
  if (text[cursor + NEXT] === "\n") {
    return DOUBLE_QUOTE_WIDTH;
  }
  if (text[cursor + NEXT] === "\r" && text[cursor + DOUBLE_QUOTE_WIDTH] === "\n") {
    return TRIPLE_WIDTH;
  }
  return START;
};

const skipWhitespace = (text: string, from: number): number => {
  let cursor = from;
  while (cursor < text.length) {
    const continuation = continuationWidthAt(text, cursor);
    if (continuation > START) {
      cursor += continuation;
    } else if (WHITESPACE.has(text[cursor] ?? "")) {
      cursor += NEXT;
    } else {
      break;
    }
  }
  return cursor;
};

/** @hime5 msch.banned-containerfile.flag-scan-state */
interface FlagScanState {
  readonly cursor: number;
  readonly quote: "" | "'" | '"';
  readonly done: boolean;
}

const escapeAdvanceWidth = (text: string, cursor: number): number => {
  const continuation = continuationWidthAt(text, cursor);
  if (continuation > START) {
    return continuation;
  }
  return DOUBLE_QUOTE_WIDTH;
};

const quotedFlagState = (text: string, state: FlagScanState): FlagScanState => {
  const ch = text[state.cursor] ?? "";
  if (state.quote === '"' && ch === "\\") {
    return { ...state, cursor: state.cursor + escapeAdvanceWidth(text, state.cursor) };
  }
  if (ch === state.quote) {
    return { ...state, cursor: state.cursor + NEXT, quote: "" };
  }
  return { ...state, cursor: state.cursor + NEXT };
};

const unquotedFlagState = (text: string, state: FlagScanState): FlagScanState => {
  const ch = text[state.cursor] ?? "";
  if (ch === "\\") {
    return { ...state, cursor: state.cursor + escapeAdvanceWidth(text, state.cursor) };
  }
  if (ch === "'" || ch === '"') {
    return { ...state, cursor: state.cursor + NEXT, quote: ch };
  }
  if (WHITESPACE.has(ch)) {
    return { ...state, done: true };
  }
  return { ...state, cursor: state.cursor + NEXT };
};

const nextFlagScanState = (text: string, state: FlagScanState): FlagScanState => {
  if (state.quote !== "") {
    return quotedFlagState(text, state);
  }
  return unquotedFlagState(text, state);
};

const advanceFlagToken = (text: string, from: number): number => {
  let state: FlagScanState = { cursor: from, quote: "", done: false };
  while (state.cursor < text.length && !state.done) {
    state = nextFlagScanState(text, state);
  }
  return state.cursor;
};

const stripBuildkitFlags = (text: string): { readonly text: string; readonly offset: number } => {
  let cursor = skipWhitespace(text, START);
  while (Str.startsWith("--")(Str.slice(cursor)(text))) {
    cursor = skipWhitespace(text, advanceFlagToken(text, cursor));
  }
  return { text: Str.slice(cursor)(text), offset: cursor };
};

type DockerInstruction = ReturnType<
  ReturnType<typeof DockerfileParser.parse>["getInstructions"]
>[number];

const runArgumentsOf = (
  source: string,
  instruction: DockerInstruction,
): { readonly text: string; readonly offset: number } => {
  const { start, end } = instruction.getRange();
  const rawStart = lineOffsetOf(source, start.line) + start.character;
  const rawEnd = lineOffsetOf(source, end.line) + end.character;
  const full = Str.slice(rawStart, rawEnd)(source);
  const afterKeyword = skipWhitespace(full, instruction.getKeyword().length);
  return { text: Str.slice(afterKeyword)(full), offset: rawStart + afterKeyword };
};

const joinLineContinuations = (text: string): string =>
  pipe(text, Str.replaceAll("\\\r\n", ""), Str.replaceAll("\\\n", ""));

const nestedScriptsOf = (
  program: string,
  args: readonly string[],
  splitText: Option.Option<string>,
): readonly string[] => [
  ...Option.toArray(shellScriptOf(program, args)),
  ...Option.toArray(splitText),
];

/** @hime5 msch.banned-containerfile.heredoc-context */
interface HeredocContext {
  readonly startOffset: number;
  readonly anchor: Option.Option<number>;
  readonly seen: ReadonlySet<string>;
  readonly matcher: BannedMatcher;
}

const matchesInHeredocBody = (
  text: string,
  bodyPos: number,
  context: HeredocContext,
): readonly CommandMatch[] => {
  const base = Option.getOrElse(context.anchor, () => context.startOffset + bodyPos);
  const found = shellLaunchMatches(text, base, context.matcher);
  return Option.match(context.anchor, {
    onNone: () => found,
    onSome: (index) =>
      pipe(
        found,
        Arr.map((match) => ({ ...match, index })),
      ),
  });
};

const commandHeredocMatches = (
  command: Command,
  context: HeredocContext,
  scan: (text: string, next: HeredocContext) => readonly CommandMatch[],
): readonly CommandMatch[] =>
  pipe(
    command.redirects,
    Arr.flatMap((part) => {
      if (part.type !== "HereDoc") {
        return [];
      }
      return Option.match(Option.fromNullishOr(part.body), {
        onNone: (): readonly CommandMatch[] => [],
        onSome: (body) => {
          const bodyBase = Option.getOrElse(context.anchor, () => context.startOffset + body.pos);
          return [
            ...matchesInHeredocBody(body.text, body.pos, context),
            ...scan(body.text, { ...context, startOffset: bodyBase }),
          ];
        },
      });
    }),
  );

const nestedScriptMatches = (
  scripts: readonly string[],
  context: HeredocContext,
  scan: (text: string, next: HeredocContext) => readonly CommandMatch[],
): readonly CommandMatch[] =>
  pipe(
    scripts,
    Arr.filter((script) => !context.seen.has(script)),
    Arr.flatMap((script) =>
      scan(script, {
        ...context,
        seen: new Set([...context.seen, script]),
      }),
    ),
  );

const heredocMatchesForCommand = (
  command: Command,
  context: HeredocContext,
  scan: (text: string, next: HeredocContext) => readonly CommandMatch[],
): readonly CommandMatch[] => {
  const words = commandWordsOf(command);
  const { split, offset } = unwrapWrapperWords(words);
  const after = Arr.drop(words, offset);
  const program = Option.match(Arr.head(after), { onNone: () => "", onSome: baseName });
  const args = Arr.drop(after, NEXT);
  const splitText = pipe(
    split,
    Option.map(({ text }) => text),
  );
  const scriptAnchor = Option.getOrElse(context.anchor, () => context.startOffset + command.pos);
  const heredocs = Option.match(
    Option.liftPredicate(commandAcceptsShellHeredoc(command), Boolean),
    {
      onNone: (): readonly CommandMatch[] => [],
      onSome: () => commandHeredocMatches(command, context, scan),
    },
  );
  return [
    ...heredocs,
    ...nestedScriptMatches(
      nestedScriptsOf(program, args, splitText),
      { ...context, anchor: Option.some(scriptAnchor) },
      scan,
    ),
  ];
};

const heredocMatchesIn = (text: string, context: HeredocContext): readonly CommandMatch[] => {
  const found: CommandMatch[] = [];
  const visit = (node: ShellNode): void => {
    if (node.type === "Command") {
      found.push(...heredocMatchesForCommand(node, context, heredocMatchesIn));
    }
    forEachChild(node, visit);
  };
  visit(parseShell(text));
  return found;
};

const execFormHeredocMatches = (
  words: readonly string[],
  startOffset: number,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const { split, offset } = unwrapWrapperWords(words);
  const after = Arr.drop(words, offset);
  const program = Option.match(Arr.head(after), { onNone: () => "", onSome: baseName });
  const splitText = pipe(
    split,
    Option.map(({ text }) => text),
  );
  const scripts = nestedScriptsOf(program, Arr.drop(after, NEXT), splitText);
  return nestedScriptMatches(
    scripts,
    { startOffset, anchor: Option.some(startOffset), seen: new Set(), matcher },
    heredocMatchesIn,
  );
};

const runMatchesIn = (
  text: string,
  baseOffset: number,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const stripped = stripBuildkitFlags(text);
  const startOffset = baseOffset + stripped.offset;
  const execForm = decodeExecForm(Str.trim(joinLineContinuations(stripped.text)));
  if (Option.isSome(execForm)) {
    return [
      ...argvMatchesAt(execForm.value, startOffset, matcher),
      ...execFormHeredocMatches(execForm.value, startOffset, matcher),
    ];
  }
  const context: HeredocContext = {
    startOffset,
    anchor: Option.none(),
    seen: new Set([stripped.text]),
    matcher,
  };
  return [
    ...shellLaunchMatches(stripped.text, startOffset, matcher),
    ...heredocMatchesIn(stripped.text, context),
  ];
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
): readonly CommandMatch[] =>
  pipe(
    DockerfileParser.parse(source).getInstructions(),
    Arr.map(unwrapOnbuild),
    Arr.filter((instruction) => Str.toUpperCase(instruction.getKeyword()) === "RUN"),
    Arr.flatMap((instruction) => {
      const { text, offset } = runArgumentsOf(source, instruction);
      return runMatchesIn(text, offset, matcher);
    }),
  );
