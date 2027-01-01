import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";

import type { Place } from "./declaration-places.ts";

/** @hime5 msch.comment-readers.config-reader-by-name */
export const CONFIG_READER = {
  dockerfile: "dockerfile",
  sql: "sql",
  toml: "toml",
  yaml: "yaml",
} as const;

/** @hime5 msch.found-comment.read-comment */
export interface ReadComment {
  readonly index: number;
  readonly text: string;
}

/** @hime5 msch.ban-comments.comment-entry */
export interface FoundComment extends ReadComment {
  readonly body: string;
  readonly places: readonly Place[];
  readonly path: readonly string[];
  readonly hashbang: boolean;
}

/** @hime5 msch.found-comment.delimiters */
const DELIMITERS: readonly (readonly [string, string])[] = [
  ["/*", "*/"],
  ["<!--", "-->"],
  ["<#", "#>"],
  ["//", ""],
  ["--", ""],
  ["#", ""],
];

/** @hime5 msch.found-comment.hashbang */
const HASHBANG = "#!";

/** @hime5 msch.found-comment.file-start */
const FILE_START = 0;

export const bodyOf = (text: string): string =>
  pipe(
    DELIMITERS,
    Arr.findFirst(
      ([open, close]) =>
        Str.startsWith(open)(text) &&
        Str.endsWith(close)(text) &&
        text.length >= open.length + close.length,
    ),
    Option.match({
      onNone: () => text,
      onSome: ([open, close]) => Str.slice(open.length, text.length - close.length)(text),
    }),
  );

export const isHashbang = ({ index, text }: ReadComment): boolean =>
  index === FILE_START && Str.startsWith(HASHBANG)(text);

/** @hime5 msch.found-comment.found */
export type Found = Effect.Effect<readonly FoundComment[], CommentsUnreadable>;

const taggedError = Schema.TaggedError;

export class CommentsUnreadable extends taggedError<
  CommentsUnreadable,
  { readonly brand: unique symbol }
>()("CommentsUnreadable", { reader: Schema.String, message: Schema.String }) {}

export const unreadable =
  (reader: string) =>
  (cause: unknown): CommentsUnreadable =>
    CommentsUnreadable.make({ reader, message: String(cause) });

const trimmed = (comment: FoundComment): FoundComment => ({
  ...comment,
  text: Str.trimEnd(comment.text),
});

export const foundComments =
  <Read extends ReadComment>(
    read: (source: string) => readonly Read[],
    detailsOf: (comment: Read) => Pick<FoundComment, "body" | "path" | "hashbang">,
  ) =>
  (source: string): readonly FoundComment[] =>
    pipe(
      read(source),
      Arr.map((comment): FoundComment => ({ ...comment, ...detailsOf(comment), places: [] })),
    );

export const unplaced = (
  read: (source: string) => readonly ReadComment[],
): ((source: string) => readonly FoundComment[]) =>
  foundComments(read, (comment) => ({
    body: bodyOf(comment.text),
    path: [],
    hashbang: isHashbang(comment),
  }));

export const commentsFrom =
  (reader: string) =>
  (read: (source: string) => readonly FoundComment[]) =>
  (source: string): Found =>
    Effect.try({
      try: () => pipe(read(source), Arr.map(trimmed)),
      catch: unreadable(reader),
    });
