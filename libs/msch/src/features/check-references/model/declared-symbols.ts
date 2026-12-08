import { groupOf } from "@r_masseater/node-repo/text";
import { Array as Arr, Effect, HashSet, Option, Record as Rec, pipe } from "effect";

import { loadLanguage, readTree } from "#/shared/lib/tree-sitter.ts";
import type { SyntaxNode } from "#/shared/lib/tree-sitter.ts";

/** @hime5 msch.declared-symbols.grammar-of Tree-sitter grammar used to parse each source file extension. */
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

/** @hime5 msch.declared-symbols.implementation Rust syntax node kind for an impl block, whose name is the type it implements. */
const IMPLEMENTATION = "impl_item";

/** @hime5 msch.declared-symbols.name-field Syntax tree field holding a declaration's name. */
const NAME_FIELD = "name";

/** @hime5 msch.declared-symbols.type-field Syntax tree field holding the type an impl block implements. */
const TYPE_FIELD = "type";

/** @hime5 msch.declared-symbols.separator Joins enclosing declaration names into a qualified symbol. */
const SEPARATOR = ".";

/** @hime5 msch.declared-symbols.extension Captures the extension of a file path. */
const EXTENSION = /\.(?<extension>[^./]+)$/u;

/** @hime5 msch.declared-symbols.first Index of the outermost name in a chain of enclosing declarations. */
const FIRST = 0;

/** @hime5 msch.declared-symbols.one Offset that leaves the innermost name out of the range of suffix starts. */
const ONE = 1;

/** @hime5 msch.declared-symbols.supported-extensions File extensions whose declarations can be read, so references to other files can be checked. */
export const supportedExtensions: readonly string[] = Rec.keys(GRAMMAR_OF);

export const grammarOf = (path: string): Option.Option<string> =>
  pipe(
    groupOf("extension")(EXTENSION.exec(path)),
    Option.flatMap((extension) => Rec.get(GRAMMAR_OF, extension)),
  );

const implementedType = (node: SyntaxNode): Option.Option<SyntaxNode> =>
  pipe(
    Option.liftPredicate(node, ({ type }) => type === IMPLEMENTATION),
    Option.flatMap((implementation) =>
      Option.fromNullishOr(implementation.childForFieldName(TYPE_FIELD)),
    ),
  );

const nameNodeOf = (node: SyntaxNode): Option.Option<SyntaxNode> =>
  pipe(
    Option.fromNullishOr(node.childForFieldName(NAME_FIELD)),
    Option.orElse(() => implementedType(node)),
  );

const suffixesOf = (chain: readonly string[]): readonly string[] =>
  pipe(
    Arr.range(FIRST, chain.length - ONE),
    Arr.map((from) => Arr.join(Arr.drop(chain, from), SEPARATOR)),
  );

const childrenOf = (node: SyntaxNode): readonly SyntaxNode[] =>
  pipe(
    node.namedChildren,
    Arr.flatMap((child) => Option.toArray(Option.fromNullishOr(child))),
  );

const namesUnder = (node: SyntaxNode, enclosing: readonly string[]): readonly string[] => {
  const own = Option.map(nameNodeOf(node), ({ text }) => text);
  const chain = Option.match(own, {
    onNone: () => enclosing,
    onSome: (name) => [...enclosing, name],
  });
  const declared = Option.match(own, { onNone: () => [], onSome: () => suffixesOf(chain) });
  return [...declared, ...Arr.flatMap(childrenOf(node), (child) => namesUnder(child, chain))];
};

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
