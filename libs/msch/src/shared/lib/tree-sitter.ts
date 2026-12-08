import { fileURLToPath } from "node:url";

import treeSitter from "@vscode/tree-sitter-wasm";
import { Effect, Option, Schema } from "effect";

import { startedOnce } from "./started-once.ts";

/** A loaded tree-sitter grammar that a parser reads source with. */
export type Language = treeSitter.Language;

/** A node of a tree-sitter parse tree. */
export type SyntaxNode = treeSitter.Node;

/** A request to parse source in a grammar and read a result from its root node. */
export interface TreeReading<Result> {
  readonly language: Language;
  readonly source: string;
  readonly read: (root: SyntaxNode) => Result;
}

/** Base class factory for the errors this module raises, under a local name. */
const taggedError = Schema.TaggedError;

export class GrammarUnreadable extends taggedError<
  GrammarUnreadable,
  { readonly brand: unique symbol }
>()("GrammarUnreadable", { grammar: Schema.String, message: Schema.String }) {}

/**
 * Key under which the one-time initialization of the tree-sitter WebAssembly runtime is remembered.
 * @hime5 msch.tree-sitter.parser-key
 */
const PARSER_KEY = "parser";

/** Starts the tree-sitter runtime once and shares that start with every later caller. */
const initParser = startedOnce<unknown>();

/** Loads each grammar once and shares the load with every later caller. */
const loadOnce = startedOnce<Language>();

/** Path of the WebAssembly file of a grammar inside the installed tree-sitter-wasm package. */
const grammarFile = (grammar: string): string =>
  fileURLToPath(import.meta.resolve(`@vscode/tree-sitter-wasm/wasm/tree-sitter-${grammar}.wasm`));

/** Loads a tree-sitter grammar by name, failing with a typed error when its file cannot be read. */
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

/** Parses source with a grammar, reads a result from the tree and frees the native memory. */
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
