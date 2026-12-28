import { launchesIn } from "@r_masseater/dravonel";
import { loadLanguage, readTree } from "@r_masseater/msch-workspace/tree-sitter";
import { baseName } from "@r_masseater/quinvaro";
import { DockerfileParser } from "dockerfile-ast";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";
import { extname } from "pathe";

import { shellStatements } from "#/literal-strings/index.ts";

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

/** @hime5 msch.banned-native.grammar-by-extension */
const GRAMMAR_BY_EXTENSION = new Map<string, string>([
  [".rs", "rust"],
  [".go", "go"],
  [".cs", "c-sharp"],
]);

/** @hime5 msch.banned-native.string-node-types */
const STRING_NODE_TYPES = new Set([
  "string_literal",
  "interpreted_string_literal",
  "raw_string_literal",
  "verbatim_string_literal",
]);

/** @hime5 msch.banned-native.whitespace */
const WHITESPACE = new Set([" ", "\t", "\r", "\n"]);

/** @hime5 msch.banned-native.rust-callee */
const RUST_CALLEE = "Command::new";

/** @hime5 msch.banned-native.go-callees */
const GO_CALLEES = new Set(["exec.Command", "exec.CommandContext"]);

/** @hime5 msch.banned-native.cs-callees */
const CS_CALLEES = new Set(["Process.Start", "ProcessStartInfo"]);

const decodeExecForm = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.NonEmptyArray(Schema.String)),
);

const shellQuote = (word: string): string => `'${Str.replaceAll("'", String.raw`'\''`)(word)}'`;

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
  const command = pipe(words, Arr.map(shellQuote), Arr.join(" "));
  const found = launchMatchesAt(command, index, matcher);
  if (Arr.isReadonlyArrayNonEmpty(found)) {
    return found;
  }
  if (matcher.isBannedProgram(first.value)) {
    return [{ index, command: first.value }];
  }
  return [];
};

const rustRawHashCount = (raw: string): number => {
  let hashes = START;
  while (raw[NEXT + hashes] === "#") {
    hashes += NEXT;
  }
  return hashes;
};

const unquoteRustRaw = (raw: string): Option.Option<string> => {
  if (!Str.startsWith("r")(raw)) {
    return Option.none();
  }
  const hashes = rustRawHashCount(raw);
  const tail = `"${Str.repeat(hashes)("#")}`;
  if (raw[NEXT + hashes] !== '"' || !Str.endsWith(tail)(raw)) {
    return Option.none();
  }
  return Option.some(Str.slice(DOUBLE_QUOTE_WIDTH + hashes, raw.length - NEXT - hashes)(raw));
};

const isQuotedBy = (raw: string, mark: string): boolean =>
  raw.length >= DOUBLE_QUOTE_WIDTH && Str.startsWith(mark)(raw) && Str.endsWith(mark)(raw);

const unquote = (raw: string): string => {
  if (Str.startsWith('@"')(raw) && Str.endsWith('"')(raw) && raw.length > DOUBLE_QUOTE_WIDTH) {
    return pipe(
      Str.slice(DOUBLE_QUOTE_WIDTH, raw.length - QUOTE_WIDTH)(raw),
      Str.replaceAll('""', '"'),
    );
  }
  const rustRaw = unquoteRustRaw(raw);
  if (Option.isSome(rustRaw)) {
    return rustRaw.value;
  }
  if (isQuotedBy(raw, '"') || isQuotedBy(raw, "`")) {
    return Str.slice(QUOTE_WIDTH, raw.length - QUOTE_WIDTH)(raw);
  }
  return raw;
};

const firstStringIn = (node: SyntaxNode): Option.Option<string> => {
  if (STRING_NODE_TYPES.has(node.type)) {
    return Option.some(unquote(node.text));
  }
  for (const child of node.namedChildren) {
    const found = pipe(Option.fromNullishOr(child), Option.flatMap(firstStringIn));
    if (Option.isSome(found)) {
      return found;
    }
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
      return pipe(
        Option.fromNullishOr(child.childForFieldName("right")),
        Option.flatMap(firstStringIn),
      );
    }
  }
  return Option.none();
};

const isNativeSpawn = (extension: string, node: SyntaxNode): boolean => {
  if (extension === ".rs" && node.type === "call_expression") {
    const fn = node.childForFieldName("function");
    return Option.exists(Option.fromNullishOr(fn), (target) =>
      Str.endsWith(RUST_CALLEE)(target.text),
    );
  }
  if (extension === ".go" && node.type === "call_expression") {
    const fn = node.childForFieldName("function");
    return Option.exists(Option.fromNullishOr(fn), (target) => GO_CALLEES.has(target.text));
  }
  if (
    extension === ".cs" &&
    (node.type === "invocation_expression" || node.type === "object_creation_expression")
  ) {
    return Option.exists(Option.fromNullishOr(csharpCalleeOf(node)), (found) =>
      CS_CALLEES.has(found.text),
    );
  }
  return false;
};

const spawnTargetIn = (extension: string, node: SyntaxNode): Option.Option<string> =>
  pipe(
    Option.fromNullishOr(node.childForFieldName("arguments")),
    Option.flatMap(firstStringIn),
    Option.orElse(() => csharpInitializerTarget(extension, node)),
  );

const walkNative =
  (extension: string, matcher: BannedMatcher) =>
  (node: SyntaxNode): readonly CommandMatch[] => {
    const own: readonly CommandMatch[] = pipe(
      Option.liftPredicate(node, (current) => isNativeSpawn(extension, current)),
      Option.flatMap((current) => spawnTargetIn(extension, current)),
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

export const isContainerfile = (name: string): boolean => {
  const base = baseName(name);
  return Str.startsWith("Containerfile")(base) || Str.startsWith("Dockerfile")(base);
};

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

const stripBuildkitFlags = (text: string): { readonly text: string; readonly offset: number } => {
  let cursor = skipWhitespace(text, START);
  while (Str.startsWith("--")(Str.slice(cursor)(text))) {
    while (cursor < text.length && !WHITESPACE.has(text[cursor] ?? "")) {
      cursor += NEXT;
    }
    cursor = skipWhitespace(text, cursor);
  }
  return { text: Str.slice(cursor)(text), offset: cursor };
};

const runBaseOffset = (
  source: string,
  instruction: ReturnType<ReturnType<typeof DockerfileParser.parse>["getInstructions"]>[number],
): number =>
  Option.match(Option.fromNullishOr(instruction.getArgumentsRange()), {
    onNone: () => lineOffsetOf(source, instruction.getRange().start.line),
    onSome: ({ start }) => lineOffsetOf(source, start.line) + start.character,
  });

const runMatchesIn = (
  text: string,
  baseOffset: number,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const execForm = decodeExecForm(Str.trim(text));
  if (Option.isSome(execForm)) {
    return argvMatchesAt(execForm.value, baseOffset, matcher);
  }
  const stripped = stripBuildkitFlags(text);
  return shellLaunchMatches(stripped.text, baseOffset + stripped.offset, matcher);
};

export const containerfileMatches = (
  source: string,
  matcher: BannedMatcher,
): readonly CommandMatch[] =>
  pipe(
    DockerfileParser.parse(source).getInstructions(),
    Arr.filter((instruction) => Str.toUpperCase(instruction.getKeyword()) === "RUN"),
    Arr.flatMap((instruction) =>
      pipe(
        Option.fromNullishOr(instruction.getArgumentsContent()),
        Option.match({
          onNone: (): readonly CommandMatch[] => [],
          onSome: (text) => runMatchesIn(text, runBaseOffset(source, instruction), matcher),
        }),
      ),
    ),
  );
