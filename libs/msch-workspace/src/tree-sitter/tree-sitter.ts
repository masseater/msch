import { fileURLToPath } from "node:url";

import treeSitter from "@vscode/tree-sitter-wasm";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";

import { startedOnce } from "#/started-once/index.ts";

/** @hime5 msch.tree-sitter.language */
type Language = treeSitter.Language;

/** @hime5 msch.tree-sitter.syntax-node */
type SyntaxNode = treeSitter.Node;

interface TreeReading<Result> {
  readonly language: Language;
  readonly source: string;
  readonly read: (root: SyntaxNode) => Result;
}

const taggedError = Schema.TaggedError;

class GrammarUnreadable extends taggedError<GrammarUnreadable, { readonly brand: unique symbol }>()(
  "GrammarUnreadable",
  { grammar: Schema.String, message: Schema.String },
) {}

/** @hime5 msch.tree-sitter.parser-key */
const PARSER_KEY = "parser";

const initParser = startedOnce<unknown>();

const loadOnce = startedOnce<Language>();

const grammarFile = (grammar: string): string =>
  fileURLToPath(import.meta.resolve(`@vscode/tree-sitter-wasm/wasm/tree-sitter-${grammar}.wasm`));

export const loadLanguage = (grammar: string): Effect.Effect<Language, GrammarUnreadable> => {
  const unreadable = (cause: unknown): GrammarUnreadable =>
    GrammarUnreadable.make({ grammar, message: String(cause) });
  return Effect.tryPromise({
    try: () => initParser(PARSER_KEY, () => treeSitter.Parser.init()),
    catch: unreadable,
  }).pipe(
    Effect.andThen(
      Effect.tryPromise({
        try: () => loadOnce(grammar, () => treeSitter.Language.load(grammarFile(grammar))),
        catch: unreadable,
      }),
    ),
  );
};

export const namedChildrenOf = (node: SyntaxNode): readonly SyntaxNode[] =>
  pipe(
    node.namedChildren,
    Arr.flatMap((child) => Option.toArray(Option.fromNullishOr(child))),
  );

export const readTree = <Result>({
  language,
  source,
  read,
}: TreeReading<Result>): Option.Option<Result> => {
  const parser = new treeSitter.Parser();
  parser.setLanguage(language);
  const tree = parser.parse(source);
  parser.delete();
  return Option.map(Option.fromNullishOr(tree), (parsed) => {
    const result = read(parsed.rootNode);
    parsed.delete();
    return result;
  });
};
