import { Array as Arr, Effect, Schema, String as Str, pipe } from "effect";

/** Comment found in a source file, with where it starts and its text. */
export interface FoundComment {
  readonly index: number;
  readonly text: string;
}

/** Reading of every comment in a file, which fails when the file cannot be parsed. */
export type Found = Effect.Effect<readonly FoundComment[], CommentsUnreadable>;

/** Local alias of the Schema tagged-error constructor, so the error class below can be declared. */
const taggedError = Schema.TaggedError;

export class CommentsUnreadable extends taggedError<
  CommentsUnreadable,
  { readonly brand: unique symbol }
>()("CommentsUnreadable", { reader: Schema.String, message: Schema.String }) {}

/** Wraps a parser failure as an error naming the reader that could not parse the file. */
export const unreadable =
  (reader: string) =>
  (cause: unknown): CommentsUnreadable =>
    CommentsUnreadable.make({ reader, message: String(cause) });

/** Drops trailing whitespace from a found comment's text. */
const trimmed = ({ index, text }: FoundComment): FoundComment => ({
  index,
  text: Str.trimEnd(text),
});

/**
 * Turns a parser-based comment reader into one that trims results and reports parse failures as
 * errors.
 */
export const commentsFrom =
  (reader: string) =>
  (read: (source: string) => readonly FoundComment[]) =>
  (source: string): Found =>
    Effect.try({
      try: () => pipe(read(source), Arr.map(trimmed)),
      catch: unreadable(reader),
    });
