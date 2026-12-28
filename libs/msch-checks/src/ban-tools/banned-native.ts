import { TREE_SITTER_GRAMMAR } from "@r_masseater/msch-vocabulary";
import { shellQuoteWord } from "@r_masseater/msch-workspace/shell-launches";
import { loadLanguage, readTree } from "@r_masseater/msch-workspace/tree-sitter";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";
import { extname } from "pathe";

import { argvMatchesAt, launchMatchesAt } from "./banned-matchers.ts";
import type { BannedMatcher, CommandMatch } from "./banned-matchers.ts";

type SyntaxNode = Parameters<Parameters<typeof readTree>[0]["read"]>[0];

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

/** @hime5 msch.banned-native.placeholder */
const PLACEHOLDER = "_";

/** @hime5 msch.banned-native.grammar-by-extension */
const GRAMMAR_BY_EXTENSION = new Map<string, string>([
  [".rs", TREE_SITTER_GRAMMAR.rust],
  [".go", TREE_SITTER_GRAMMAR.go],
  [".cs", TREE_SITTER_GRAMMAR["c-sharp"]],
  [".csx", TREE_SITTER_GRAMMAR["c-sharp"]],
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

const unquoteInterpolated = (raw: string): Option.Option<string> => {
  if (Str.startsWith('$"')(raw) && Str.endsWith('"')(raw) && raw.length >= TRIPLE_QUOTE_WIDTH) {
    const quoted = Str.slice(NEXT)(raw);
    return decodeJsonString(quoted).pipe(
      Option.getOrElse(() => Str.slice(DOUBLE_QUOTE_WIDTH, raw.length - QUOTE_WIDTH)(raw)),
      Option.some,
    );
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

const nonNullChildren = (node: SyntaxNode): readonly SyntaxNode[] =>
  pipe(
    node.namedChildren,
    Arr.filter((child): child is SyntaxNode => child !== null),
  );

const isStaticStringNode = (node: SyntaxNode): boolean =>
  STRING_NODE_TYPES.has(node.type) &&
  !pipe(
    nonNullChildren(node),
    Arr.some(({ type }) => type === "interpolation"),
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
      nonNullChildren(node),
      Arr.findFirst(isStaticStringNode),
      Option.map((child) => unquote(child.text)),
    );
  }
  return Option.none();
};

/** @hime5 msch.banned-native.sequence-arg-types */
const SEQUENCE_ARG_NODE_TYPES = new Set([
  "array_expression",
  "token_tree",
  "initializer_expression",
]);

/** @hime5 msch.banned-native.array-creation-types */
const ARRAY_CREATION_NODE_TYPES = new Set([
  "array_creation_expression",
  "implicit_array_creation_expression",
]);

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

const unwrappedCollectionTarget = (node: SyntaxNode): Option.Option<SyntaxNode> => {
  if (node.type === "reference_expression" || node.type === "argument") {
    return Arr.head(nonNullChildren(node));
  }
  if (node.type === "macro_invocation") {
    return macroCollectionArgs(node);
  }
  if (ARRAY_CREATION_NODE_TYPES.has(node.type)) {
    return pipe(
      nonNullChildren(node),
      Arr.findFirst(({ type }) => type === "initializer_expression"),
    );
  }
  return Option.none();
};

const collectionStringArgs = (node: SyntaxNode | null): Option.Option<readonly string[]> => {
  if (node === null) {
    return Option.none();
  }
  if (SEQUENCE_ARG_NODE_TYPES.has(node.type)) {
    return sequenceStringArgs(node);
  }
  return unwrappedCollectionTarget(node).pipe(Option.flatMap(collectionStringArgs));
};

const csharpCalleeOf = (node: SyntaxNode): SyntaxNode | null => {
  if (node.type === "invocation_expression") {
    return node.childForFieldName("function");
  }
  return node.childForFieldName("type");
};

const isAssignmentNamed = (child: SyntaxNode, targetName: string): boolean => {
  if (child.type !== "assignment_expression") {
    return false;
  }
  return Option.exists(
    Option.fromNullishOr(child.childForFieldName("left")),
    (left) => left.text === targetName,
  );
};

const csharpInitializerAssignment = (
  node: SyntaxNode,
  targetName: string,
): Option.Option<SyntaxNode> =>
  pipe(
    Option.fromNullishOr(node.childForFieldName("initializer")),
    Option.flatMap((init) =>
      pipe(
        nonNullChildren(init),
        Arr.findFirst((child) => isAssignmentNamed(child, targetName)),
      ),
    ),
    Option.flatMap((assignment) => Option.fromNullishOr(assignment.childForFieldName("right"))),
  );

const isCsharpSpawnCallee = (text: string): boolean =>
  pipe(
    Arr.fromIterable(CS_CALLEES),
    Arr.some((callee) => text === callee || Str.endsWith(`.${callee}`)(text)),
  );

const argsNodeChildren = (node: SyntaxNode): readonly SyntaxNode[] =>
  Option.match(Option.fromNullishOr(node.childForFieldName("arguments")), {
    onNone: (): readonly SyntaxNode[] => [],
    onSome: nonNullChildren,
  });

const goCommandMatches = (
  node: SyntaxNode,
  argIndex: number,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const args = argsNodeChildren(node);
  const prog = Option.flatMap(Arr.get(args, argIndex), directStringArg);
  if (Option.isNone(prog)) {
    return [];
  }
  const rest = pipe(
    Arr.drop(args, argIndex + NEXT),
    Arr.map((arg) => Option.getOrElse(directStringArg(arg), () => PLACEHOLDER)),
  );
  return argvMatchesAt([prog.value, ...rest], node.startIndex, matcher);
};

const rustBuilderStepArgs = (call: SyntaxNode, method: string): readonly string[] => {
  const args = argsNodeChildren(call);
  if (method === "arg") {
    return [
      Arr.head(args).pipe(
        Option.flatMap(directStringArg),
        Option.getOrElse(() => PLACEHOLDER),
      ),
    ];
  }
  if (method === "args") {
    return Arr.head(args).pipe(
      Option.flatMap(collectionStringArgs),
      Option.getOrElse((): readonly string[] => []),
    );
  }
  return [];
};

const nextRustBuilderCall = (
  current: SyntaxNode,
): Option.Option<{ readonly call: SyntaxNode; readonly method: string }> =>
  Option.fromNullishOr(current.parent).pipe(
    Option.filter((fieldExpr) => fieldExpr.type === "field_expression"),
    Option.filter((fieldExpr) =>
      Option.exists(
        Option.fromNullishOr(fieldExpr.childForFieldName("value")),
        (value) => value.id === current.id,
      ),
    ),
    Option.flatMap((fieldExpr) =>
      Option.fromNullishOr(fieldExpr.parent).pipe(
        Option.filter((call) => call.type === "call_expression"),
        Option.map((call) => ({
          call,
          method: Option.fromNullishOr(fieldExpr.childForFieldName("field")).pipe(
            Option.map(({ text }) => text),
            Option.getOrElse(() => ""),
          ),
        })),
      ),
    ),
  );

const rustChainedArgs = (start: SyntaxNode): readonly string[] => {
  const collected: string[] = [];
  let next = nextRustBuilderCall(start);
  while (Option.isSome(next)) {
    collected.push(...rustBuilderStepArgs(next.value.call, next.value.method));
    next = nextRustBuilderCall(next.value.call);
  }
  return collected;
};

const rustCommandMatches = (node: SyntaxNode, matcher: BannedMatcher): readonly CommandMatch[] => {
  const prog = Option.flatMap(Arr.head(argsNodeChildren(node)), directStringArg);
  if (Option.isNone(prog)) {
    return [];
  }
  return argvMatchesAt([prog.value, ...rustChainedArgs(node)], node.startIndex, matcher);
};

const csharpArgsLineMatches = (
  call: { readonly prog: string; readonly argsLine: string; readonly index: number },
  matcher: BannedMatcher,
): readonly CommandMatch[] =>
  launchMatchesAt(`${shellQuoteWord(call.prog)} ${call.argsLine}`, call.index, matcher);

const csharpPositionalMatches = (
  prog: string,
  node: SyntaxNode,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const second = Arr.get(argsNodeChildren(node), NEXT);
  if (Option.isNone(second)) {
    return [];
  }
  const asLine = directStringArg(second.value);
  if (Option.isSome(asLine)) {
    return csharpArgsLineMatches({ prog, argsLine: asLine.value, index: node.startIndex }, matcher);
  }
  return Option.match(collectionStringArgs(second.value), {
    onNone: (): readonly CommandMatch[] => [],
    onSome: (els) => argvMatchesAt([prog, ...els], node.startIndex, matcher),
  });
};

const csharpInitializerMatches = (
  prog: string,
  node: SyntaxNode,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const fromLine = pipe(
    csharpInitializerAssignment(node, "Arguments"),
    Option.flatMap(directStringArg),
    Option.match({
      onNone: (): readonly CommandMatch[] => [],
      onSome: (argsLine) =>
        csharpArgsLineMatches({ prog, argsLine, index: node.startIndex }, matcher),
    }),
  );
  const fromList = pipe(
    csharpInitializerAssignment(node, "ArgumentList"),
    Option.flatMap(collectionStringArgs),
    Option.match({
      onNone: (): readonly CommandMatch[] => [],
      onSome: (els) => argvMatchesAt([prog, ...els], node.startIndex, matcher),
    }),
  );
  return [...fromLine, ...fromList];
};

const csharpCommandMatches = (
  node: SyntaxNode,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const prog = pipe(
    Arr.head(argsNodeChildren(node)),
    Option.flatMap(directStringArg),
    Option.orElse(() =>
      Option.flatMap(csharpInitializerAssignment(node, "FileName"), directStringArg),
    ),
  );
  if (Option.isNone(prog)) {
    return [];
  }
  const detailed = [
    ...csharpPositionalMatches(prog.value, node, matcher),
    ...csharpInitializerMatches(prog.value, node, matcher),
  ];
  if (Arr.isReadonlyArrayNonEmpty(detailed)) {
    return detailed;
  }
  return argvMatchesAt([prog.value], node.startIndex, matcher);
};

const rustNodeMatches = (node: SyntaxNode, matcher: BannedMatcher): readonly CommandMatch[] => {
  if (node.type !== "call_expression") {
    return [];
  }
  const isMatch = Option.exists(
    Option.fromNullishOr(node.childForFieldName("function")),
    (target) => Str.endsWith(RUST_CALLEE)(target.text),
  );
  if (isMatch) {
    return rustCommandMatches(node, matcher);
  }
  return [];
};

const goNodeMatches = (node: SyntaxNode, matcher: BannedMatcher): readonly CommandMatch[] => {
  if (node.type !== "call_expression") {
    return [];
  }
  const argIndex = Option.fromNullishOr(node.childForFieldName("function")).pipe(
    Option.flatMap((target) => Option.fromUndefinedOr(GO_CALLEE_ARG_INDEX.get(target.text))),
  );
  return Option.match(argIndex, {
    onNone: (): readonly CommandMatch[] => [],
    onSome: (index) => goCommandMatches(node, index, matcher),
  });
};

const csharpNodeMatches = (node: SyntaxNode, matcher: BannedMatcher): readonly CommandMatch[] => {
  if (node.type !== "invocation_expression" && node.type !== "object_creation_expression") {
    return [];
  }
  const isMatch = Option.exists(Option.fromNullishOr(csharpCalleeOf(node)), (target) =>
    isCsharpSpawnCallee(target.text),
  );
  if (isMatch) {
    return csharpCommandMatches(node, matcher);
  }
  return [];
};

const nativeNodeMatches = (
  extension: string,
  node: SyntaxNode,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  if (extension === ".rs") {
    return rustNodeMatches(node, matcher);
  }
  if (extension === ".go") {
    return goNodeMatches(node, matcher);
  }
  if (extension === ".cs") {
    return csharpNodeMatches(node, matcher);
  }
  return [];
};

const walkNative =
  (extension: string, matcher: BannedMatcher) =>
  (node: SyntaxNode): readonly CommandMatch[] => [
    ...nativeNodeMatches(extension, node, matcher),
    ...pipe(nonNullChildren(node), Arr.flatMap(walkNative(extension, matcher))),
  ];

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
        readTree({ language, source, read: walkNative(extension, matcher) }),
        (): readonly CommandMatch[] => [],
      ),
    ),
    Effect.orElseSucceed((): readonly CommandMatch[] => []),
  );
};
