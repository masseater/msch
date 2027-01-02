import { TREE_SITTER_GRAMMAR } from "@r_masseater/msch-vocabulary";
import { shellQuoteWord } from "@r_masseater/msch-workspace/shell-launches";
import { loadLanguage, readTree } from "@r_masseater/msch-workspace/tree-sitter";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { extname } from "pathe";

import { argvMatchesAt, launchMatchesAt } from "./banned-matchers.ts";
import type { BannedMatcher, CommandMatch } from "./banned-matchers.ts";
import { collectionStringArgs } from "./banned-native-collections.ts";
import type { MacroCollectionResolver } from "./banned-native-collections.ts";
import { normalizeRustUnicodeEscapes } from "./banned-native-rust-source.ts";
import {
  PLACEHOLDER,
  RUST_BLOCK_NODE_TYPES,
  directStringArg,
  nonNullChildren,
  normalizedCalleeText,
  unterminatedBlockInStatement,
} from "./banned-native-strings.ts";

type SyntaxNode = Parameters<Parameters<typeof readTree>[0]["read"]>[0];

type LoadedLanguage = Effect.Success<ReturnType<typeof loadLanguage>>;

/** @hime5 msch.banned-native.start */
const START = 0;

/** @hime5 msch.banned-native.after-context */
const AFTER_CONTEXT = 1;

/** @hime5 msch.banned-native.step */
const STEP = 1;

/** @hime5 msch.banned-native.quote-width */
const QUOTE_WIDTH = 1;

/** @hime5 msch.banned-native.after-head */
const AFTER_HEAD = 1;

/** @hime5 msch.banned-native.min-macro-body-width */
const MIN_MACRO_BODY_WIDTH = 2;

/** @hime5 msch.banned-native.grammar-by-extension */
const GRAMMAR_BY_EXTENSION = new Map<string, string>([
  [".rs", TREE_SITTER_GRAMMAR.rust],
  [".go", TREE_SITTER_GRAMMAR.go],
  [".cs", TREE_SITTER_GRAMMAR["c-sharp"]],
  [".csx", TREE_SITTER_GRAMMAR["c-sharp"]],
]);

/** @hime5 msch.banned-native.rust-callee */
const RUST_CALLEE = "Command::new";

/** @hime5 msch.banned-native.go-callees */
const GO_CALLEE_ARG_INDEX = new Map<string, number>([
  ["exec.Command", START],
  ["exec.CommandContext", AFTER_CONTEXT],
]);

/** @hime5 msch.banned-native.cs-callees */
const CS_CALLEES = new Set(["Process.Start", "ProcessStartInfo"]);

const csharpCalleeOf = (node: SyntaxNode): Option.Option<SyntaxNode> => {
  if (node.type === "invocation_expression") {
    return Option.fromNullOr(node.childForFieldName("function"));
  }
  return Option.fromNullOr(node.childForFieldName("type"));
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
    Arr.some(
      (callee) =>
        text === callee || Str.endsWith(`.${callee}`)(text) || Str.endsWith(`::${callee}`)(text),
    ),
  );

const argsNodeChildren = (node: SyntaxNode): readonly SyntaxNode[] =>
  Option.match(Option.fromNullishOr(node.childForFieldName("arguments")), {
    onNone: (): readonly SyntaxNode[] => [],
    onSome: nonNullChildren,
  });

const goArgStrings = (arg: SyntaxNode): readonly string[] => {
  const direct = directStringArg(arg);
  if (Option.isSome(direct)) {
    return [direct.value];
  }
  if (arg.type === "variadic_argument") {
    return Option.getOrElse(collectionStringArgs(arg), (): readonly string[] => [PLACEHOLDER]);
  }
  return [PLACEHOLDER];
};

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
  const rest = pipe(Arr.drop(args, argIndex + STEP), Arr.flatMap(goArgStrings));
  return argvMatchesAt([prog.value, ...rest], node.startIndex, matcher);
};

const isRustVecMacro = (node: SyntaxNode): boolean =>
  Option.exists(Option.fromNullishOr(node.childForFieldName("macro")), (macroNode) => {
    const name = normalizedCalleeText(macroNode);
    return name === "vec" || Str.endsWith("::vec")(name);
  });

const vecMacroInnerSource = (node: SyntaxNode): Option.Option<string> => {
  if (!isRustVecMacro(node)) {
    return Option.none();
  }
  return pipe(
    nonNullChildren(node),
    Arr.findFirst(({ type }) => type === "token_tree"),
    Option.map(({ text }) => text),
    Option.filter((raw) => raw.length >= MIN_MACRO_BODY_WIDTH),
    Option.map((raw) => Str.slice(QUOTE_WIDTH, raw.length - QUOTE_WIDTH)(raw)),
  );
};

const firstLetValueInRoot = (root: SyntaxNode): Option.Option<SyntaxNode> =>
  pipe(
    Arr.head(nonNullChildren(root)),
    Option.flatMap((fnItem) => Option.fromNullishOr(fnItem.childForFieldName("body"))),
    Option.flatMap((body) => Arr.head(nonNullChildren(body))),
    Option.flatMap((letDecl) => Option.fromNullishOr(letDecl.childForFieldName("value"))),
  );

const readReparsedVecArray = (
  root: SyntaxNode,
  resolver: MacroCollectionResolver,
): Option.Option<readonly string[]> => {
  if (root.hasError) {
    return Option.none();
  }
  return pipe(
    firstLetValueInRoot(root),
    Option.flatMap((arrayNode) => collectionStringArgs(arrayNode, resolver)),
  );
};

const createRustVecMacroResolver =
  (language: LoadedLanguage, seen: ReadonlySet<string>): MacroCollectionResolver =>
  (node) =>
    pipe(
      vecMacroInnerSource(node),
      Option.filter((inner) => !seen.has(inner)),
      Option.flatMap((inner) => {
        const nextResolver = createRustVecMacroResolver(language, new Set([...seen, inner]));
        return pipe(
          readTree({
            language,
            source: `fn _m() {\nlet _v = [\n${inner}\n];\n}`,
            read: (root) => readReparsedVecArray(root, nextResolver),
          }),
          Option.flatten,
        );
      }),
    );

const rustBuilderStepArgs = (
  call: SyntaxNode,
  method: string,
  resolveMacro: MacroCollectionResolver,
): readonly string[] => {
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
      Option.flatMap((head) => collectionStringArgs(head, resolveMacro)),
      Option.getOrElse((): readonly string[] => []),
    );
  }
  return [];
};

/** @hime5 msch.banned-native.rust-builder-wrappers */
const RUST_BUILDER_WRAPPERS = new Set(["parenthesized_expression", "reference_expression"]);

const isBuilderWrapperParent = (node: SyntaxNode, parent: SyntaxNode): boolean => {
  if (RUST_BUILDER_WRAPPERS.has(parent.type)) {
    return true;
  }
  if (RUST_BLOCK_NODE_TYPES.has(parent.type)) {
    return Option.exists(Arr.last(nonNullChildren(parent)), (tail) => tail.id === node.id);
  }
  return Option.exists(unterminatedBlockInStatement(parent), (inner) => inner.id === node.id);
};

const climbBuilderWrappers = (node: SyntaxNode): SyntaxNode =>
  Option.fromNullishOr(node.parent).pipe(
    Option.filter((parent) => isBuilderWrapperParent(node, parent)),
    Option.match({ onNone: () => node, onSome: climbBuilderWrappers }),
  );

const isWrappedCalleeParent = (node: SyntaxNode, parent: SyntaxNode): boolean => {
  if (parent.type === "parenthesized_expression") {
    return true;
  }
  if (parent.type === "generic_function") {
    return Option.exists(
      Option.fromNullishOr(parent.childForFieldName("function")),
      (fn) => fn.id === node.id,
    );
  }
  return false;
};

const climbRustCalleeWrappers = (node: SyntaxNode): SyntaxNode =>
  Option.fromNullishOr(node.parent).pipe(
    Option.filter((parent) => isWrappedCalleeParent(node, parent)),
    Option.match({ onNone: () => node, onSome: climbRustCalleeWrappers }),
  );

const callFromFieldExpression = (
  fieldExpr: SyntaxNode,
): Option.Option<{ readonly call: SyntaxNode; readonly method: string }> => {
  const climbedCallee = climbRustCalleeWrappers(fieldExpr);
  return Option.fromNullishOr(climbedCallee.parent).pipe(
    Option.filter((call) => call.type === "call_expression"),
    Option.filter((call) =>
      Option.exists(
        Option.fromNullishOr(call.childForFieldName("function")),
        (fn) => fn.id === climbedCallee.id,
      ),
    ),
    Option.map((call) => ({
      call,
      method: Option.fromNullishOr(fieldExpr.childForFieldName("field")).pipe(
        Option.map(({ text }) => text),
        Option.getOrElse(() => ""),
      ),
    })),
  );
};

const nextRustBuilderCall = (
  current: SyntaxNode,
): Option.Option<{ readonly call: SyntaxNode; readonly method: string }> => {
  const climbed = climbBuilderWrappers(current);
  return Option.fromNullishOr(climbed.parent).pipe(
    Option.filter((fieldExpr) => fieldExpr.type === "field_expression"),
    Option.filter((fieldExpr) =>
      Option.exists(
        Option.fromNullishOr(fieldExpr.childForFieldName("value")),
        (value) => value.id === climbed.id,
      ),
    ),
    Option.flatMap(callFromFieldExpression),
  );
};

const rustChainedArgs = (
  start: SyntaxNode,
  resolveMacro: MacroCollectionResolver,
): readonly string[] => {
  const collected: string[] = [];
  let next = nextRustBuilderCall(start);
  while (Option.isSome(next)) {
    collected.push(...rustBuilderStepArgs(next.value.call, next.value.method, resolveMacro));
    next = nextRustBuilderCall(next.value.call);
  }
  return collected;
};

const rustCommandMatches = (
  node: SyntaxNode,
  matcher: BannedMatcher,
  resolveMacro: MacroCollectionResolver,
): readonly CommandMatch[] => {
  const prog = Option.flatMap(Arr.head(argsNodeChildren(node)), directStringArg);
  if (Option.isNone(prog)) {
    return [];
  }
  return argvMatchesAt(
    [prog.value, ...rustChainedArgs(node, resolveMacro)],
    node.startIndex,
    matcher,
  );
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
  const second = Arr.get(argsNodeChildren(node), AFTER_HEAD);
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

const rustNodeMatches = (
  node: SyntaxNode,
  matcher: BannedMatcher,
  resolveMacro: MacroCollectionResolver,
): readonly CommandMatch[] => {
  if (node.type !== "call_expression") {
    return [];
  }
  const isMatch = Option.exists(
    Option.fromNullishOr(node.childForFieldName("function")),
    (target) => Str.endsWith(RUST_CALLEE)(normalizedCalleeText(target)),
  );
  if (isMatch) {
    return rustCommandMatches(node, matcher, resolveMacro);
  }
  return [];
};

const goNodeMatches = (node: SyntaxNode, matcher: BannedMatcher): readonly CommandMatch[] => {
  if (node.type !== "call_expression") {
    return [];
  }
  const argIndex = Option.fromNullishOr(node.childForFieldName("function")).pipe(
    Option.flatMap((target) =>
      Option.fromUndefinedOr(GO_CALLEE_ARG_INDEX.get(normalizedCalleeText(target))),
    ),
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
  const isMatch = Option.exists(csharpCalleeOf(node), (target) =>
    isCsharpSpawnCallee(normalizedCalleeText(target)),
  );
  if (isMatch) {
    return csharpCommandMatches(node, matcher);
  }
  return [];
};

/** @hime5 msch.banned-native.walk-context */
interface NativeWalkContext {
  readonly grammar: string;
  readonly matcher: BannedMatcher;
  readonly rustMacros: MacroCollectionResolver;
}

const nativeNodeMatches = (
  context: NativeWalkContext,
  node: SyntaxNode,
): readonly CommandMatch[] => {
  if (context.grammar === TREE_SITTER_GRAMMAR.rust) {
    return rustNodeMatches(node, context.matcher, context.rustMacros);
  }
  if (context.grammar === TREE_SITTER_GRAMMAR.go) {
    return goNodeMatches(node, context.matcher);
  }
  if (context.grammar === TREE_SITTER_GRAMMAR["c-sharp"]) {
    return csharpNodeMatches(node, context.matcher);
  }
  return [];
};

const walkNative =
  (context: NativeWalkContext) =>
  (node: SyntaxNode): readonly CommandMatch[] => [
    ...nativeNodeMatches(context, node),
    ...pipe(nonNullChildren(node), Arr.flatMap(walkNative(context))),
  ];

export const isNativeFile = (name: string): boolean => GRAMMAR_BY_EXTENSION.has(extname(name));

export const nativeMatchesIn = (
  name: string,
  source: string,
  matcher: BannedMatcher,
): Effect.Effect<readonly CommandMatch[]> => {
  const grammar = Option.fromUndefinedOr(GRAMMAR_BY_EXTENSION.get(extname(name)));
  if (Option.isNone(grammar)) {
    return Effect.succeed([]);
  }
  return loadLanguage(grammar.value).pipe(
    Effect.map((language) => {
      const context: NativeWalkContext = {
        grammar: grammar.value,
        matcher,
        rustMacros: createRustVecMacroResolver(language, new Set()),
      };
      let prepared = source;
      if (grammar.value === TREE_SITTER_GRAMMAR.rust) {
        prepared = normalizeRustUnicodeEscapes(source);
      }
      return Option.getOrElse(
        readTree({ language, source: prepared, read: walkNative(context) }),
        (): readonly CommandMatch[] => [],
      );
    }),
    Effect.orElseSucceed((): readonly CommandMatch[] => []),
  );
};
