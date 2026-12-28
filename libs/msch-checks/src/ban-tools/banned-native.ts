import { TREE_SITTER_GRAMMAR } from "@r_masseater/msch-vocabulary";
import { launchesIn, shellQuoteWord } from "@r_masseater/msch-workspace/shell-launches";
import { loadLanguage, readTree } from "@r_masseater/msch-workspace/tree-sitter";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { extname } from "pathe";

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

/** @hime5 msch.banned-native.rust-callee */
const RUST_CALLEE = "Command::new";

/** @hime5 msch.banned-native.go-callees */
const GO_CALLEE_ARG_INDEX = new Map<string, number>([
  ["exec.Command", START],
  ["exec.CommandContext", NEXT],
]);

/** @hime5 msch.banned-native.cs-callees */
const CS_CALLEES = new Set(["Process.Start", "ProcessStartInfo"]);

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

export const commandValueMatches = (
  value: string,
  index: number,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  if (matcher.isBannedProgram(value)) {
    return [{ index, command: value }];
  }
  return launchMatchesAt(value, index, matcher);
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

/** @hime5 msch.banned-native.tool-versions-comment */
const HASH = "#";

export const toolVersionsMatches = (
  source: string,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const found: CommandMatch[] = [];
  let offset = START;
  for (const line of Str.split("\n")(source)) {
    const trimmed = Str.trim(line);
    if (Str.isNonEmpty(trimmed) && !Str.startsWith(HASH)(trimmed)) {
      const tool = pipe(
        launchesIn(trimmed),
        Arr.head,
        Option.flatMap(({ words }) => Arr.head(words)),
        Option.filter(matcher.isBannedToolName),
      );
      if (Option.isSome(tool)) {
        found.push({ index: offset, command: tool.value });
      }
    }
    offset += line.length + NEXT;
  }
  return found;
};
