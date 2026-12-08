import { Option, String as Str, pipe } from "effect";

/** @hime5 msch.quote-line.line-break Line separator counted to turn a character offset into a line number. */
const LINE_BREAK = "\n";

/** @hime5 msch.quote-line.text-start Offset where the text before a quote begins. */
const START = 0;

/** @internal */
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
