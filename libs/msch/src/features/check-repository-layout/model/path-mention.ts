import { Array as Arr, Option, Order, String as Str, pipe } from "effect";

export interface PathMention {
  readonly field: string;
  readonly text: string;
  readonly candidates: readonly string[];
  readonly index: number;
}

/** @hime5 msch.path-mention.fallback-offset Offset reported when the mentioned text cannot be found in the source, so the finding falls on the first character. */
const START = 0;

/** @hime5 msch.path-mention.quotes Quote characters a mentioned path may be wrapped in, tried first so the match lands on the quoted string rather than on a substring elsewhere. */
const QUOTES = ['"', "'"];

const firstIndex = (source: string, needles: readonly string[]): Option.Option<number> => {
  const found = pipe(
    needles,
    Arr.flatMap((needle) => Option.toArray(Str.indexOf(needle)(source))),
  );
  return Arr.head(Arr.sort(found, Order.Number));
};

const quoted = (text: string): readonly string[] =>
  pipe(
    QUOTES,
    Arr.map((quote) => `${quote}${text}${quote}`),
  );

export const indexOfText =
  (source: string) =>
  (text: string): number =>
    pipe(
      firstIndex(source, quoted(text)),
      Option.orElse(() => firstIndex(source, [text])),
      Option.getOrElse(() => START),
    );
