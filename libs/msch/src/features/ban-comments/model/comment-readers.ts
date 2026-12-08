import { isComment, isTag, isText } from "domhandler";
import type { AnyNode, Text } from "domhandler";
import {
  Array as Arr,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import { DomUtils, parseDocument } from "htmlparser2";

import { loadLanguage, readTree } from "#/shared/lib/tree-sitter.ts";
import type { Language } from "#/shared/lib/tree-sitter.ts";

import { dockerfileComments, sqlComments, tomlComments, yamlComments } from "./config-comments.ts";
import { commentsFrom, unreadable } from "./found-comment.ts";
import type { CommentsUnreadable, Found, FoundComment } from "./found-comment.ts";

/** @hime5 msch.comment-readers.grammar-by-name Tree-sitter grammars keyed by themselves, so a file type picks its comment reader by naming a grammar rather than spelling it. */
export const GRAMMAR = {
  bash: "bash",
  "c-sharp": "c-sharp",
  cpp: "cpp",
  css: "css",
  javascript: "javascript",
  powershell: "powershell",
  rust: "rust",
  tsx: "tsx",
  typescript: "typescript",
} as const;

/** @hime5 msch.comment-readers.grammars Languages whose comments are read with a tree-sitter grammar. */
const GRAMMARS = [
  GRAMMAR.bash,
  GRAMMAR["c-sharp"],
  GRAMMAR.cpp,
  GRAMMAR.css,
  GRAMMAR.javascript,
  GRAMMAR.powershell,
  GRAMMAR.rust,
  GRAMMAR.tsx,
  GRAMMAR.typescript,
] as const;

export type Grammar = (typeof GRAMMARS)[number];

/** @hime5 msch.comment-readers.markup-by-name Markup languages keyed by themselves, read with an HTML or XML parser, so the reader table names them rather than spelling them. */
const MARKUP = { html: "html", xml: "xml" } as const;

export type Markup = (typeof MARKUP)[keyof typeof MARKUP];

/** @hime5 msch.comment-readers.readers Every way of reading a file's comments: the tree-sitter grammars, the markup parsers, and the readers of config and query formats. */
const READERS = [
  ...GRAMMARS,
  MARKUP.html,
  MARKUP.xml,
  "dockerfile",
  "sql",
  "toml",
  "yaml",
] as const;

export type Reader = (typeof READERS)[number];

export type Grammars = (grammar: Grammar) => Option.Option<Language>;

/** @hime5 msch.comment-readers.comment-nodes Syntax node kinds that hold comments in the supported grammars. */
const COMMENT_NODES = ["comment", "line_comment", "block_comment", "multiline_comment"];

/** @hime5 msch.comment-readers.start Offset used when a text node has no recorded position. */
const START = 0;

/** @hime5 msch.comment-readers.next Step past an end index, which points at the last character. */
const NEXT = 1;

/** @hime5 msch.comment-readers.none Empty result for nodes that hold no comments. */
const NONE: readonly FoundComment[] = [];

const loadGrammar = (
  grammar: Grammar,
): Effect.Effect<readonly [Grammar, Language], CommentsUnreadable> =>
  loadLanguage(grammar).pipe(
    Effect.mapBoth({
      onFailure: ({ message }) => unreadable(grammar)(message),
      onSuccess: (language) => [grammar, language] as const,
    }),
  );

export const loadGrammars = Effect.fn("loadGrammars")(function* loadGrammars() {
  const loaded = yield* Effect.forEach(GRAMMARS, (grammar) => loadGrammar(grammar), {
    concurrency: 1,
  });
  const languages = Rec.fromEntries(loaded);
  const grammars: Grammars = (grammar) => Rec.get(languages, grammar);
  return grammars;
});

const commentNodesIn = (language: Language, source: string): readonly FoundComment[] =>
  pipe(
    readTree({
      language,
      source,
      read: (root) =>
        pipe(
          root.descendantsOfType(COMMENT_NODES),
          Arr.filter(Predicate.isNotNullish),
          Arr.map((node) => ({ index: node.startIndex, text: node.text })),
        ),
    }),
    Option.getOrElse(() => NONE),
  );

const syntaxComments =
  (grammars: Grammars, grammar: Grammar) =>
  (source: string): Found =>
    Option.match(grammars(grammar), {
      onNone: () => Effect.fail(unreadable(grammar)("the grammar is not loaded")),
      onSome: (language) => commentsFrom(grammar)((text) => commentNodesIn(language, text))(source),
    });

/** @hime5 msch.comment-readers.script-type Script type attributes that mean JavaScript. */
const SCRIPT_TYPE = /^(?:|module|text\/javascript|application\/javascript)$/iu;

/** @hime5 msch.comment-readers.shader-type Script type attributes that mean shader code, read as C++. */
const SHADER_TYPE = /shader|glsl/iu;

interface EmbeddingTag {
  readonly name: string;
  readonly attribs: Readonly<Record<string, string>>;
}

const scriptGrammar = (attribs: EmbeddingTag["attribs"]): Option.Option<Grammar> => {
  const type = Rec.get(attribs, "type").pipe(
    Option.getOrElse(() => ""),
    Str.trim,
  );
  if (Rec.get(attribs, "lang").pipe(Option.contains("ts"))) {
    return Option.some<Grammar>("typescript");
  }
  if (SHADER_TYPE.test(type)) {
    return Option.some<Grammar>("cpp");
  }
  return Option.liftPredicate<Grammar>("javascript", () => SCRIPT_TYPE.test(type));
};

/** @hime5 msch.comment-readers.embedded-grammars Markup elements that embed code and how to pick their grammar. */
const EMBEDDED_GRAMMARS: Readonly<
  Record<string, (attribs: EmbeddingTag["attribs"]) => Option.Option<Grammar>>
> = {
  style: () => Option.some<Grammar>("css"),
  script: scriptGrammar,
};

const embeddedGrammar = ({ name, attribs }: EmbeddingTag): Option.Option<Grammar> =>
  Rec.get(EMBEDDED_GRAMMARS, name).pipe(Option.flatMap((grammarOf) => grammarOf(attribs)));

const shifted =
  (offset: number) =>
  ({ index, text }: FoundComment): FoundComment => ({ index: index + offset, text });

const markupComment =
  (source: string) =>
  (node: AnyNode): readonly FoundComment[] => {
    if (!isComment(node) || node.startIndex === null || node.endIndex === null) {
      return NONE;
    }
    return [
      { index: node.startIndex, text: Str.slice(node.startIndex, node.endIndex + NEXT)(source) },
    ];
  };

const textComments =
  (grammars: Grammars, grammar: Grammar) =>
  (text: Text): Found => {
    const shift = shifted(text.startIndex ?? START);
    return syntaxComments(grammars, grammar)(text.data).pipe(Effect.map(Arr.map(shift)));
  };

const embeddedComments =
  (grammars: Grammars) =>
  (node: AnyNode): Found => {
    if (!isTag(node)) {
      return Effect.succeed(NONE);
    }
    const texts = pipe(node.children, Arr.filter(isText));
    return Option.match(embeddedGrammar(node), {
      onNone: () => Effect.succeed(NONE),
      onSome: (grammar) =>
        pipe(
          texts,
          (items) => Effect.forEach(items, textComments(grammars, grammar), { concurrency: 1 }),
          Effect.map(Arr.flatten),
        ),
    });
  };

const markupComments =
  (grammars: Grammars, markup: Markup) =>
  (source: string): Found =>
    Effect.gen(function* readMarkup() {
      const document = parseDocument(source, {
        xmlMode: markup === "xml",
        withStartIndices: true,
        withEndIndices: true,
      });
      const nodes = DomUtils.filter(() => true, document.children, true);
      const own = pipe(nodes, Arr.flatMap(markupComment(source)));
      if (markup === "xml") {
        return own;
      }
      const embedded = yield* Effect.forEach(nodes, embeddedComments(grammars), { concurrency: 1 });
      return [...own, ...Arr.flatten(embedded)];
    });

const isGrammar = (reader: Reader): reader is Grammar => pipe(GRAMMARS, Arr.contains(reader));

export const commentsWith =
  (grammars: Grammars) =>
  (reader: Reader, source: string): Found => {
    if (isGrammar(reader)) {
      return syntaxComments(grammars, reader)(source);
    }
    const readers = {
      html: markupComments(grammars, MARKUP.html),
      xml: markupComments(grammars, MARKUP.xml),
      yaml: yamlComments,
      toml: tomlComments,
      sql: sqlComments,
      dockerfile: dockerfileComments,
    } satisfies Record<Exclude<Reader, Grammar>, (text: string) => Found>;
    return readers[reader](source);
  };
