import { Option, String as Str, pipe } from "effect";

const LINE_BREAK = "\n";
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
