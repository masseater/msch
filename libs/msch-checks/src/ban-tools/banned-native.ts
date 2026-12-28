import { SHELL_INTERPRETERS, TREE_SITTER_GRAMMAR } from "@r_masseater/msch-vocabulary";
import { launchesIn, shellQuoteWord } from "@r_masseater/msch-workspace/shell-launches";
import { loadLanguage, readTree } from "@r_masseater/msch-workspace/tree-sitter";
import { baseName } from "@r_masseater/quinvaro";
import { DockerfileParser } from "dockerfile-ast";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";
import { extname } from "pathe";
import { forEachChild, parse as parseShell } from "unbash";
import type { SyntaxNode as ShellNode } from "unbash";

import { shellStatements } from "#/literal-strings/index.ts";

export { scalarText } from "#/literal-strings/index.ts";

type Launch = ReturnType<typeof launchesIn>[number];
type SyntaxNode = Parameters<Parameters<typeof readTree>[0]["read"]>[0];

/** @hime5 msch.banned-sources.command-match */
export interface CommandMatch {
  readonly index: number;
  readonly command: string;
}

/** @hime5 msch.banned-sources.matcher */
export interface BannedMatcher {
  readonly isBannedProgram: (program: string) => boolean;
  readonly bannedLaunch: (launch: Launch) => Option.Option<string>;
  readonly isBannedAction: (uses: string) => boolean;
  readonly isBannedToolName: (tool: string) => boolean;
}

/** @hime5 msch.banned-native.start */
const START = 0;

/** @hime5 msch.banned-native.next */
const NEXT = 1;

/** @hime5 msch.banned-native.quote-width */
const QUOTE_WIDTH = 1;

/** @hime5 msch.banned-native.double-quote-width */
const DOUBLE_QUOTE_WIDTH = 2;

/** @hime5 msch.banned-native.triple-quote-width */
const TRIPLE_QUOTE_WIDTH = 3;

/** @hime5 msch.banned-native.grammar-by-extension */
const GRAMMAR_BY_EXTENSION = new Map<string, string>([
  [".rs", TREE_SITTER_GRAMMAR.rust],
  [".go", TREE_SITTER_GRAMMAR.go],
  [".cs", TREE_SITTER_GRAMMAR["c-sharp"]],
]);

/** @hime5 msch.banned-native.string-node-types */
const STRING_NODE_TYPES = new Set([
  "string_literal",
  "interpreted_string_literal",
  "interpolated_string_expression",
  "raw_string_literal",
  "verbatim_string_literal",
]);

/** @hime5 msch.banned-native.whitespace */
const WHITESPACE = new Set([" ", "\t", "\r", "\n"]);

/** @hime5 msch.banned-native.rust-callee */
const RUST_CALLEE = "Command::new";

/** @hime5 msch.banned-native.go-callees */
const GO_CALLEE_ARG_INDEX = new Map<string, number>([
  ["exec.Command", START],
  ["exec.CommandContext", NEXT],
]);

/** @hime5 msch.banned-native.cs-callees */
const CS_CALLEES = new Set(["Process.Start", "ProcessStartInfo"]);

const decodeExecForm = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.NonEmptyArray(Schema.String)),
);

export const launchMatchesAt = (
  text: string,
  index: number,
  matcher: BannedMatcher,
): readonly CommandMatch[] =>
  pipe(
    launchesIn(text),
    Arr.flatMap((launch) =>
      pipe(
        matcher.bannedLaunch(launch),
        Option.map((command): CommandMatch => ({ index, command })),
        Option.toArray,
      ),
    ),
  );

export const argvMatchesAt = (
  words: readonly string[],
  index: number,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const first = Arr.head(words);
  if (Option.isNone(first)) {
    return [];
  }
  const command = pipe(words, Arr.map(shellQuoteWord), Arr.join(" "));
  const found = launchMatchesAt(command, index, matcher);
  if (Arr.isReadonlyArrayNonEmpty(found)) {
    return found;
  }
  if (matcher.isBannedProgram(first.value)) {
    return [{ index, command: first.value }];
  }
  return [];
};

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
  if (quotes < TRIPLE_QUOTE_WIDTH || raw.length < dollars + quotes + quotes) {
    return Option.none();
  }
  if (!Str.endsWith(Str.repeat(quotes)('"'))(raw)) {
    return Option.none();
  }
  return Option.some(trimRawMultiline(Str.slice(dollars + quotes, raw.length - quotes)(raw)));
};

const rustRawPrefixStart = (raw: string): Option.Option<number> => {
  if (Str.startsWith("r")(raw)) {
    return Option.some(NEXT);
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

const unquoteInterpolated = (raw: string): Option.Option<string> => {
  if (Str.startsWith('$"')(raw) && Str.endsWith('"')(raw) && raw.length >= TRIPLE_QUOTE_WIDTH) {
    return Option.some(Str.slice(DOUBLE_QUOTE_WIDTH, raw.length - QUOTE_WIDTH)(raw));
  }
  return Option.none();
};

const unquote = (raw: string): string => {
  const special = pipe(
    unquoteVerbatim(raw),
    Option.orElse(() => unquoteCsharpRaw(raw)),
    Option.orElse(() => unquoteInterpolated(raw)),
    Option.orElse(() => unquoteRustRaw(raw)),
  );
  if (Option.isSome(special)) {
    return special.value;
  }
  if (isQuotedBy(raw, '"') || isQuotedBy(raw, "`")) {
    return Str.slice(QUOTE_WIDTH, raw.length - QUOTE_WIDTH)(raw);
  }
  return raw;
};

const isStaticStringNode = (node: SyntaxNode): boolean =>
  STRING_NODE_TYPES.has(node.type) &&
  !pipe(
    node.namedChildren,
    Arr.some((child) =>
      Option.exists(Option.fromNullishOr(child), ({ type }) => type === "interpolation"),
    ),
  );

const directStringArg = (node: SyntaxNode | null): Option.Option<string> => {
  if (node === null) {
    return Option.none();
  }
  if (isStaticStringNode(node)) {
    return Option.some(unquote(node.text));
  }
  if (node.type === "argument") {
    return pipe(
      node.namedChildren,
      Arr.findFirst((child): child is SyntaxNode => child !== null && isStaticStringNode(child)),
      Option.map((child) => unquote(child.text)),
    );
  }
  return Option.none();
};

const csharpCalleeOf = (node: SyntaxNode): SyntaxNode | null => {
  if (node.type === "invocation_expression") {
    return node.childForFieldName("function");
  }
  return node.childForFieldName("type");
};

const isFileNameAssignment = (child: SyntaxNode | null): child is SyntaxNode => {
  if (child === null) {
    return false;
  }
  if (child.type !== "assignment_expression") {
    return false;
  }
  return Option.exists(
    Option.fromNullishOr(child.childForFieldName("left")),
    (left) => left.text === "FileName",
  );
};

const csharpInitializerTarget = (extension: string, node: SyntaxNode): Option.Option<string> => {
  if (extension !== ".cs") {
    return Option.none();
  }
  const initializer = Option.fromNullishOr(node.childForFieldName("initializer"));
  if (Option.isNone(initializer)) {
    return Option.none();
  }
  for (const child of initializer.value.namedChildren) {
    if (isFileNameAssignment(child)) {
      return directStringArg(child.childForFieldName("right"));
    }
  }
  return Option.none();
};

const isCsharpSpawnCallee = (text: string): boolean =>
  pipe(
    Arr.fromIterable(CS_CALLEES),
    Arr.some((callee) => text === callee || Str.endsWith(`.${callee}`)(text)),
  );

const nativeSpawnArgIndex = (extension: string, node: SyntaxNode): Option.Option<number> => {
  if (extension === ".rs" && node.type === "call_expression") {
    return pipe(
      Option.fromNullishOr(node.childForFieldName("function")),
      Option.filter((target) => Str.endsWith(RUST_CALLEE)(target.text)),
      Option.as(START),
    );
  }
  if (extension === ".go" && node.type === "call_expression") {
    return pipe(
      Option.fromNullishOr(node.childForFieldName("function")),
      Option.flatMap((target) => Option.fromUndefinedOr(GO_CALLEE_ARG_INDEX.get(target.text))),
    );
  }
  if (
    extension === ".cs" &&
    (node.type === "invocation_expression" || node.type === "object_creation_expression")
  ) {
    return pipe(
      Option.fromNullishOr(csharpCalleeOf(node)),
      Option.filter((target) => isCsharpSpawnCallee(target.text)),
      Option.as(START),
    );
  }
  return Option.none();
};

const spawnTargetIn = (
  extension: string,
  node: SyntaxNode,
  argIndex: number,
): Option.Option<string> =>
  pipe(
    Option.fromNullishOr(node.childForFieldName("arguments")),
    Option.flatMap((argsNode) => Arr.get(argsNode.namedChildren, argIndex)),
    Option.flatMap(directStringArg),
    Option.orElse(() => csharpInitializerTarget(extension, node)),
  );

const walkNative =
  (extension: string, matcher: BannedMatcher) =>
  (node: SyntaxNode): readonly CommandMatch[] => {
    const own: readonly CommandMatch[] = pipe(
      nativeSpawnArgIndex(extension, node),
      Option.flatMap((argIndex) => spawnTargetIn(extension, node, argIndex)),
      Option.filter(matcher.isBannedProgram),
      Option.map((command): CommandMatch => ({ index: node.startIndex, command })),
      Option.toArray,
    );
    const nested = pipe(
      node.namedChildren,
      Arr.filter((child): child is SyntaxNode => Option.isSome(Option.fromNullishOr(child))),
      Arr.flatMap(walkNative(extension, matcher)),
    );
    return [...own, ...nested];
  };

export const isNativeFile = (name: string): boolean => GRAMMAR_BY_EXTENSION.has(extname(name));

export const nativeMatchesIn = (
  name: string,
  source: string,
  matcher: BannedMatcher,
): Effect.Effect<readonly CommandMatch[]> => {
  const extension = extname(name);
  const grammar = Option.fromUndefinedOr(GRAMMAR_BY_EXTENSION.get(extension));
  if (Option.isNone(grammar)) {
    return Effect.succeed([]);
  }
  return loadLanguage(grammar.value).pipe(
    Effect.map((language) =>
      Option.getOrElse(
        readTree({
          language,
          source,
          read: walkNative(extension, matcher),
        }),
        (): readonly CommandMatch[] => [],
      ),
    ),
    Effect.orElseSucceed((): readonly CommandMatch[] => []),
  );
};

export const shellLaunchMatches = (
  source: string,
  base: number,
  matcher: BannedMatcher,
): readonly CommandMatch[] =>
  pipe(
    shellStatements(source),
    Arr.flatMap(({ pos, text: slice }) =>
      pipe(
        launchesIn(slice),
        Arr.flatMap((launch) =>
          pipe(
            matcher.bannedLaunch(launch),
            Option.map((command): CommandMatch => ({ index: base + pos, command })),
            Option.toArray,
          ),
        ),
      ),
    ),
  );

export { isContainerfileName as isContainerfile } from "@r_masseater/msch-workspace/scanned-files";

const lineOffsetOf = (source: string, lineStart: number): number => {
  let offset = START;
  for (const line of Arr.take(Str.split("\n")(source), lineStart)) {
    offset += line.length + NEXT;
  }
  return offset;
};

const skipWhitespace = (text: string, from: number): number => {
  let cursor = from;
  while (cursor < text.length && WHITESPACE.has(text[cursor] ?? "")) {
    cursor += NEXT;
  }
  return cursor;
};

/** @hime5 msch.banned-native.flag-scan-state */
interface FlagScanState {
  readonly cursor: number;
  readonly quote: "" | "'" | '"';
  readonly done: boolean;
}

const quotedFlagState = (ch: string, state: FlagScanState): FlagScanState => {
  if (state.quote === '"' && ch === "\\") {
    return { ...state, cursor: state.cursor + DOUBLE_QUOTE_WIDTH };
  }
  if (ch === state.quote) {
    return { ...state, cursor: state.cursor + NEXT, quote: "" };
  }
  return { ...state, cursor: state.cursor + NEXT };
};

const unquotedFlagState = (ch: string, state: FlagScanState): FlagScanState => {
  if (ch === "\\") {
    return { ...state, cursor: state.cursor + DOUBLE_QUOTE_WIDTH };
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
  const ch = text[state.cursor] ?? "";
  if (state.quote !== "") {
    return quotedFlagState(ch, state);
  }
  return unquotedFlagState(ch, state);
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

const runArgumentsOf = (
  source: string,
  instruction: ReturnType<ReturnType<typeof DockerfileParser.parse>["getInstructions"]>[number],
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

const isScriptHeredocCommand = (name: ShellNode | undefined): boolean =>
  Option.match(Option.fromUndefinedOr(name), {
    onNone: () => true,
    onSome: (node) =>
      node.type === "Word" && Arr.contains(SHELL_INTERPRETERS, baseName(node.value)),
  });

const bareHeredocBodiesIn = (
  text: string,
): readonly { readonly text: string; readonly pos: number }[] => {
  const bodies: { readonly text: string; readonly pos: number }[] = [];
  const visit = (node: ShellNode): void => {
    if (node.type === "Command" && isScriptHeredocCommand(node.name)) {
      for (const part of node.redirects) {
        if (part.type === "HereDoc") {
          bodies.push(...Option.toArray(Option.fromNullishOr(part.body)));
        }
      }
    }
    forEachChild(node, visit);
  };
  visit(parseShell(text));
  return bodies;
};

const heredocMatchesIn = (
  text: string,
  startOffset: number,
  matcher: BannedMatcher,
): readonly CommandMatch[] =>
  pipe(
    bareHeredocBodiesIn(text),
    Arr.flatMap(({ text: body, pos }) => shellLaunchMatches(body, startOffset + pos, matcher)),
  );

const runMatchesIn = (
  text: string,
  baseOffset: number,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const stripped = stripBuildkitFlags(text);
  const startOffset = baseOffset + stripped.offset;
  const execForm = decodeExecForm(Str.trim(joinLineContinuations(stripped.text)));
  if (Option.isSome(execForm)) {
    return argvMatchesAt(execForm.value, startOffset, matcher);
  }
  return [
    ...shellLaunchMatches(stripped.text, startOffset, matcher),
    ...heredocMatchesIn(stripped.text, startOffset, matcher),
  ];
};

type DockerInstruction = ReturnType<
  ReturnType<typeof DockerfileParser.parse>["getInstructions"]
>[number];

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
