import { TREE_SITTER_GRAMMAR } from "@r_masseater/msch-vocabulary";
import { loadLanguage, readTree } from "@r_masseater/msch-workspace/tree-sitter";
import { Array as Arr, Effect, HashSet, Option, Record as Rec, String as Str, pipe } from "effect";
import { extname } from "pathe";

type SyntaxNode = Parameters<Parameters<typeof readTree>[0]["read"]>[0];

/** @hime5 msch.declared-symbols.grammar-of */
const GRAMMAR_OF: Readonly<Record<string, string>> = {
  ts: TREE_SITTER_GRAMMAR.typescript,
  mts: TREE_SITTER_GRAMMAR.typescript,
  cts: TREE_SITTER_GRAMMAR.typescript,
  tsx: TREE_SITTER_GRAMMAR.tsx,
  js: TREE_SITTER_GRAMMAR.javascript,
  mjs: TREE_SITTER_GRAMMAR.javascript,
  cjs: TREE_SITTER_GRAMMAR.javascript,
  jsx: TREE_SITTER_GRAMMAR.javascript,
  rs: TREE_SITTER_GRAMMAR.rust,
  py: TREE_SITTER_GRAMMAR.python,
  go: TREE_SITTER_GRAMMAR.go,
  java: TREE_SITTER_GRAMMAR.java,
  rb: TREE_SITTER_GRAMMAR.ruby,
  php: TREE_SITTER_GRAMMAR.php,
  cs: TREE_SITTER_GRAMMAR["c-sharp"],
  cpp: TREE_SITTER_GRAMMAR.cpp,
};

/** @hime5 msch.declared-symbols.implementation */
const IMPLEMENTATION = "impl_item";

/** @hime5 msch.declared-symbols.name-field */
const NAME_FIELD = "name";

/** @hime5 msch.declared-symbols.type-field */
const TYPE_FIELD = "type";

/** @hime5 msch.declared-symbols.separator */
const SEPARATOR = ".";

/** @hime5 msch.declared-symbols.first */
const FIRST = 0;

/** @hime5 msch.declared-symbols.one */
const ONE = 1;

/** @hime5 msch.declared-symbols.supported-extensions */
export const supportedExtensions: readonly string[] = Rec.keys(GRAMMAR_OF);

export const grammarOf = (path: string): Option.Option<string> => {
  const extension = extname(path);
  if (!Str.startsWith(SEPARATOR)(extension)) {
    return Option.none();
  }
  return Rec.get(GRAMMAR_OF, Str.slice(SEPARATOR.length)(extension));
};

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

export const declaredSymbols = Effect.fn(function* declaredSymbols(
  grammar: string,
  source: string,
) {
  const language = yield* loadLanguage(grammar);
  return pipe(
    readTree({ language, source, read: (root) => HashSet.fromIterable(namesUnder(root, [])) }),
    Option.getOrElse(() => HashSet.empty<string>()),
  );
});
