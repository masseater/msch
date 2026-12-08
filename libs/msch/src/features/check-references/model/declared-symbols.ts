import { groupOf } from "@r_masseater/node-repo/text";
import { Array as Arr, Effect, HashSet, Option, Record as Rec, pipe } from "effect";

import { loadLanguage, readTree } from "#/shared/lib/tree-sitter.ts";
import type { SyntaxNode } from "#/shared/lib/tree-sitter.ts";

/**
 * Tree-sitter grammar used to parse each source file extension.
 * @hime5 msch.declared-symbols.grammar-of
 */
const GRAMMAR_OF: Readonly<Record<string, string>> = {
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "tsx",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "javascript",
  rs: "rust",
  py: "python",
  go: "go",
  java: "java",
  rb: "ruby",
  php: "php",
  cs: "c-sharp",
  cpp: "cpp",
};

/**
 * Rust syntax node kind for an impl block, whose name is the type it implements.
 * @hime5 msch.declared-symbols.implementation
 */
const IMPLEMENTATION = "impl_item";

/**
 * Syntax tree field holding a declaration's name.
 * @hime5 msch.declared-symbols.name-field
 */
const NAME_FIELD = "name";

/**
 * Syntax tree field holding the type an impl block implements.
 * @hime5 msch.declared-symbols.type-field
 */
const TYPE_FIELD = "type";

/**
 * Joins enclosing declaration names into a qualified symbol.
 * @hime5 msch.declared-symbols.separator
 */
const SEPARATOR = ".";

/**
 * Captures the extension of a file path.
 * @hime5 msch.declared-symbols.extension
 */
const EXTENSION = /\.(?<extension>[^./]+)$/u;

/**
 * Index of the outermost name in a chain of enclosing declarations.
 * @hime5 msch.declared-symbols.first
 */
const FIRST = 0;

/**
 * Offset that leaves the innermost name out of the range of suffix starts.
 * @hime5 msch.declared-symbols.one
 */
const ONE = 1;

/**
 * File extensions whose declarations can be read, so references to other files can be checked.
 * @hime5 msch.declared-symbols.supported-extensions
 */
export const supportedExtensions: readonly string[] = Rec.keys(GRAMMAR_OF);

/** Grammar for a file path, absent when its extension is not supported. */
export const grammarOf = (path: string): Option.Option<string> =>
  pipe(
    groupOf("extension")(EXTENSION.exec(path)),
    Option.flatMap((extension) => Rec.get(GRAMMAR_OF, extension)),
  );

/** Type node an impl block implements, absent for other nodes. */
const implementedType = (node: SyntaxNode): Option.Option<SyntaxNode> =>
  pipe(
    Option.liftPredicate(node, ({ type }) => type === IMPLEMENTATION),
    Option.flatMap((implementation) =>
      Option.fromNullishOr(implementation.childForFieldName(TYPE_FIELD)),
    ),
  );

/** Node naming a declaration, falling back to the implemented type for impl blocks. */
const nameNodeOf = (node: SyntaxNode): Option.Option<SyntaxNode> =>
  pipe(
    Option.fromNullishOr(node.childForFieldName(NAME_FIELD)),
    Option.orElse(() => implementedType(node)),
  );

/**
 * Every qualified form of a nested name, from fully qualified down to the name inside its parent.
 */
const suffixesOf = (chain: readonly string[]): readonly string[] =>
  pipe(
    Arr.range(FIRST, chain.length - ONE),
    Arr.map((from) => Arr.join(Arr.drop(chain, from), SEPARATOR)),
  );

/** Named child nodes of a syntax node, leaving out missing ones. */
const childrenOf = (node: SyntaxNode): readonly SyntaxNode[] =>
  pipe(
    node.namedChildren,
    Arr.flatMap((child) => Option.toArray(Option.fromNullishOr(child))),
  );

/**
 * Collects every declared name and its qualified forms under a node, tracking enclosing
 * declarations.
 */
const namesUnder = (node: SyntaxNode, enclosing: readonly string[]): readonly string[] => {
  const own = Option.map(nameNodeOf(node), ({ text }) => text);
  const chain = Option.match(own, {
    onNone: () => enclosing,
    onSome: (name) => [...enclosing, name],
  });
  const declared = Option.match(own, { onNone: () => [], onSome: () => suffixesOf(chain) });
  return [...declared, ...Arr.flatMap(childrenOf(node), (child) => namesUnder(child, chain))];
};

/**
 * Parses a source file and gives the set of symbols it declares, so a reference to a symbol in it
 * can be verified.
 */
export const declaredSymbols = Effect.fn("declaredSymbols")(function* declaredSymbols(
  grammar: string,
  source: string,
) {
  const language = yield* loadLanguage(grammar);
  return pipe(
    readTree({ language, source, read: (root) => HashSet.fromIterable(namesUnder(root, [])) }),
    Option.getOrElse(() => HashSet.empty<string>()),
  );
});
