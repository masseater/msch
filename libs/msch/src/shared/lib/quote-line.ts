import { Option, String as Str, pipe } from "effect";

/**
 * Line separator counted to turn a character offset into a line number.
 * @hime5 msch.quote-line.line-break
 */
const LINE_BREAK = "\n";

/**
 * Offset where the text before a quote begins.
 * @hime5 msch.quote-line.text-start
 */
const START = 0;

/**
 * Finds the one-based line where a quoted passage first appears in a file, so an agent finding can
 * point at it.
 * @internal
 */
export const lineOfQuote = ({
  text,
  quote,
}: {
  readonly text: string;
  readonly quote: string;
}): Option.Option<number> => {
  if (Str.isEmpty(quote)) {
    return Option.none();
  }
  return pipe(
    Str.indexOf(quote)(text),
    Option.map((index) => pipe(Str.slice(START, index)(text), Str.split(LINE_BREAK)).length),
  );
};
