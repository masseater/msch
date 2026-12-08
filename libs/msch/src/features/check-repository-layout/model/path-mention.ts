import { Array as Arr, Option, Order, String as Str, pipe } from "effect";

/**
 * A path written in a config field, with the files it may point at and where it sits in the source,
 * so a layout finding can be reported at that spot.
 */
export interface PathMention {
  readonly field: string;
  readonly text: string;
  readonly candidates: readonly string[];
  readonly index: number;
}

/**
 * Offset reported when the mentioned text cannot be found in the source, so the finding falls on
 * the first character.
 * @hime5 msch.path-mention.fallback-offset
 */
const START = 0;

/**
 * Quote characters a mentioned path may be wrapped in, tried first so the match lands on the quoted
 * string rather than on a substring elsewhere.
 * @hime5 msch.path-mention.quotes
 */
const QUOTES = ['"', "'"];

/** Finds the earliest position in the source at which any of the given needles occurs. */
const firstIndex = (source: string, needles: readonly string[]): Option.Option<number> => {
  const found = pipe(
    needles,
    Arr.flatMap((needle) => Option.toArray(Str.indexOf(needle)(source))),
  );
  return Arr.head(Arr.sort(found, Order.Number));
};

/** Wraps a text in each kind of quote, giving the forms it takes as a string literal. */
const quoted = (text: string): readonly string[] =>
  pipe(
    QUOTES,
    Arr.map((quote) => `${quote}${text}${quote}`),
  );

/**
 * Locates where a mentioned path appears in a config source, preferring its quoted form and falling
 * back to the file start.
 */
export const indexOfText =
  (source: string) =>
  (text: string): number =>
    pipe(
      firstIndex(source, quoted(text)),
      Option.orElse(() => firstIndex(source, [text])),
      Option.getOrElse(() => START),
    );
