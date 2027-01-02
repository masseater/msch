import { scriptLanguage } from "@r_masseater/fu4";
import { SCRIPT_LANGUAGE, TREE_SITTER_GRAMMAR } from "@r_masseater/msch-vocabulary";
import { loadLanguage, readTree } from "@r_masseater/msch-workspace/tree-sitter";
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

import { dockerfileComments, sqlComments, tomlComments, yamlComments } from "./config-comments.ts";
import { CONFIG_READER, commentsFrom, unplaced, unreadable } from "./found-comment.ts";
import type { CommentsUnreadable, Found, FoundComment, ReadComment } from "./found-comment.ts";
import { isScript, scriptComments } from "./script-comments.ts";
import type { Script } from "./script-comments.ts";

type Language = Effect.Success<ReturnType<typeof loadLanguage>>;

/** @hime5 msch.comment-readers.shell-grammar */
export const SHELL_GRAMMAR = scriptLanguage();

const GRAMMARS = [
  SHELL_GRAMMAR.bash,
  TREE_SITTER_GRAMMAR["c-sharp"],
  TREE_SITTER_GRAMMAR.cpp,
  TREE_SITTER_GRAMMAR.css,
  SHELL_GRAMMAR.powershell,
  TREE_SITTER_GRAMMAR.rust,
] as const;

export type Grammar = (typeof GRAMMARS)[number];

const SYNTAXES = [...GRAMMARS, ...Rec.keys(SCRIPT_LANGUAGE)];

type Syntax = (typeof SYNTAXES)[number];

/** @hime5 msch.comment-readers.markup-by-name */
export const MARKUP = { html: "html", xml: "xml" } as const;

export type Markup = (typeof MARKUP)[keyof typeof MARKUP];

const READERS = [
  ...SYNTAXES,
  MARKUP.html,
  MARKUP.xml,
  CONFIG_READER.dockerfile,
  CONFIG_READER.sql,
  CONFIG_READER.toml,
  CONFIG_READER.yaml,
] as const;

export type Reader = (typeof READERS)[number];

/** @hime5 msch.comment-readers.grammars-type */
export type Grammars = (grammar: Grammar) => Option.Option<Language>;

/** @hime5 msch.comment-readers.comment-nodes */
const COMMENT_NODES = ["comment", "line_comment", "block_comment", "multiline_comment"];

/** @hime5 msch.comment-readers.start */
const START = 0;

/** @hime5 msch.comment-readers.step */
const STEP = 1;

/** @hime5 msch.comment-readers.no-comments */
const NO_COMMENTS: readonly ReadComment[] = [];

const loadGrammar = (
  grammar: Grammar,
): Effect.Effect<readonly [Grammar, Language], CommentsUnreadable> =>
  loadLanguage(grammar).pipe(
    Effect.mapBoth({
      onFailure: ({ message }) => unreadable(grammar)(message),
      onSuccess: (language) => [grammar, language] as const,
    }),
  );

export const loadGrammars = Effect.fn(function* loadGrammars() {
  const loaded = yield* Effect.forEach(GRAMMARS, (grammar) => loadGrammar(grammar), {
    concurrency: 1,
  });
  const languages = Rec.fromEntries(loaded);
  const grammars: Grammars = (grammar) => Rec.get(languages, grammar);
  return grammars;
});

const commentNodesIn =
  (language: Language) =>
  (source: string): readonly ReadComment[] =>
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
      Option.getOrElse(() => NO_COMMENTS),
    );

const syntaxComments =
  (grammars: Grammars, grammar: Syntax) =>
  (source: string): Found => {
    if (isScript(grammar)) {
      return scriptComments(grammar)(source);
    }
    return Option.match(grammars(grammar), {
      onNone: () => Effect.fail(unreadable(grammar)("the grammar is not loaded")),
      onSome: (language) => commentsFrom(grammar)(unplaced(commentNodesIn(language)))(source),
    });
  };

/** @hime5 msch.comment-readers.script-types */
const SCRIPT_TYPES = new Set(["", "module", "text/javascript", "application/javascript"]);

/** @hime5 msch.comment-readers.embedding-tag */
interface EmbeddingTag {
  readonly name: string;
  readonly attribs: Readonly<Record<string, string>>;
}

const langGrammar = (lang: string): Option.Option<Script> => {
  const lower = Str.toLowerCase(Str.trim(lang));
  if (lower === SCRIPT_LANGUAGE.tsx) {
    return Option.some<Script>(TREE_SITTER_GRAMMAR.tsx);
  }
  if (lower === SCRIPT_LANGUAGE.typescript || lower === "mts" || lower === "cts") {
    return Option.some<Script>(TREE_SITTER_GRAMMAR.typescript);
  }
  return Option.none();
};

const scriptGrammar = (attribs: EmbeddingTag["attribs"]): Option.Option<Syntax> => {
  const type = Rec.get(attribs, "type").pipe(
    Option.getOrElse(() => ""),
    Str.trim,
    Str.toLowerCase,
  );
  const fromLang = Rec.get(attribs, "lang").pipe(Option.flatMap(langGrammar));
  if (Option.isSome(fromLang)) {
    return fromLang;
  }
  if (Str.includes("shader")(type) || Str.includes("glsl")(type)) {
    return Option.some<Grammar>(TREE_SITTER_GRAMMAR.cpp);
  }
  return Option.liftPredicate<Script>(TREE_SITTER_GRAMMAR.javascript, () => SCRIPT_TYPES.has(type));
};

/** @hime5 msch.comment-readers.embedded-grammars */
const EMBEDDED_GRAMMARS: Readonly<
  Record<string, (attribs: EmbeddingTag["attribs"]) => Option.Option<Syntax>>
> = {
  style: () => Option.some<Grammar>(TREE_SITTER_GRAMMAR.css),
  script: scriptGrammar,
};

const embeddedGrammar = ({ name, attribs }: EmbeddingTag): Option.Option<Syntax> =>
  Rec.get(EMBEDDED_GRAMMARS, name).pipe(Option.flatMap((grammarOf) => grammarOf(attribs)));

const shifted =
  (offset: number) =>
  (comment: FoundComment): FoundComment => {
    if (offset > START) {
      return { ...comment, index: comment.index + offset, hashbang: false };
    }
    return { ...comment, index: comment.index + offset };
  };

const markupComment =
  (source: string) =>
  (node: AnyNode): readonly FoundComment[] => {
    if (!isComment(node) || node.startIndex === null || node.endIndex === null) {
      return [];
    }
    return [
      {
        index: node.startIndex,
        text: Str.slice(node.startIndex, node.endIndex + STEP)(source),
        body: node.data,
        places: [],
        path: [],
        hashbang: false,
      },
    ];
  };

const textComments =
  (grammars: Grammars, grammar: Syntax) =>
  (text: Text): Found => {
    const shift = shifted(text.startIndex ?? START);
    return syntaxComments(grammars, grammar)(text.data).pipe(Effect.map(Arr.map(shift)));
  };

const embeddedComments =
  (grammars: Grammars) =>
  (node: AnyNode): Found => {
    if (!isTag(node)) {
      return Effect.succeed([]);
    }
    const texts = pipe(node.children, Arr.filter(isText));
    return Option.match(embeddedGrammar(node), {
      onNone: () => Effect.succeed([]),
      onSome: (grammar) =>
        pipe(
          texts,
          (items) => Effect.forEach(items, textComments(grammars, grammar), { concurrency: 1 }),
          Effect.map(Arr.flatten),
        ),
    });
  };

const markupComments = (grammars: Grammars, markup: Markup): ((source: string) => Found) =>
  Effect.fn(function* readMarkup(source: string) {
    const document = parseDocument(source, {
      xmlMode: markup === MARKUP.xml,
      withStartIndices: true,
      withEndIndices: true,
    });
    const nodes = DomUtils.filter(() => true, document.children, true);
    const own = pipe(nodes, Arr.flatMap(markupComment(source)));
    if (markup === MARKUP.xml) {
      return own;
    }
    const embedded = yield* Effect.forEach(nodes, embeddedComments(grammars), { concurrency: 1 });
    return [...own, ...Arr.flatten(embedded)];
  });

const isSyntax = (reader: Reader): reader is Syntax => pipe(SYNTAXES, Arr.contains(reader));

export const commentsWith =
  (grammars: Grammars) =>
  (reader: Reader, source: string): Found => {
    if (isSyntax(reader)) {
      return syntaxComments(grammars, reader)(source);
    }
    const readers = {
      html: markupComments(grammars, MARKUP.html),
      xml: markupComments(grammars, MARKUP.xml),
      yaml: yamlComments,
      toml: tomlComments,
      sql: sqlComments,
      dockerfile: dockerfileComments,
    } satisfies Record<Exclude<Reader, Syntax>, (text: string) => Found>;
    return readers[reader](source);
  };
