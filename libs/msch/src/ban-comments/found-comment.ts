import { Array as Arr, Effect, Schema, String as Str, pipe } from "effect";

import type { Place } from "./declaration-places.ts";

/** @hime5 msch.found-comment.read-comment */
export interface ReadComment {
  readonly index: number;
  readonly text: string;
}

/** @hime5 msch.found-comment.found-comment */
export interface FoundComment extends ReadComment {
  readonly places: readonly Place[];
}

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

export const unplaced =
  (read: (source: string) => readonly ReadComment[]) =>
  (source: string): readonly FoundComment[] =>
    pipe(
      read(source),
      Arr.map((comment): FoundComment => ({ ...comment, places: [] })),
    );

export const commentsFrom =
  (reader: string) =>
  (read: (source: string) => readonly FoundComment[]) =>
  (source: string): Found =>
    Effect.try({
      try: () => pipe(read(source), Arr.map(trimmed)),
      catch: unreadable(reader),
    });
