import { Array as Arr, Option, Schema, String as Str, pipe } from "effect";

const LINE_BREAK = "\n";
const FIRST_LINE = 1;
const START = 0;

const Violation = Schema.Struct({
  status: Schema.Literal("violation"),
  line: Schema.Int,
  quote: Schema.String,
  reason: Schema.String,
});

const Pass = Schema.Struct({ status: Schema.Literal("pass") });

const Unknown = Schema.Struct({ status: Schema.Literal("unknown"), reason: Schema.String });

/** @internal */
export const DecidedVerdictSchema = Schema.Union([Violation, Pass]);

/** @internal */
export type DecidedVerdict = typeof DecidedVerdictSchema.Type;

/** @internal */
export type Verdict = DecidedVerdict | typeof Unknown.Type;

/** @internal */
export const unknownBecause = (reason: string): Verdict => ({ status: "unknown", reason });

/** @internal */
export const isDecided = (verdict: Verdict): verdict is DecidedVerdict =>
  verdict.status !== "unknown";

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

/** @internal */
export const textOfLine = ({
  text,
  line,
}: {
  readonly text: string;
  readonly line: number;
}): string =>
  pipe(
    Str.split(text, LINE_BREAK),
    Arr.get(line - FIRST_LINE),
    Option.getOrElse(() => ""),
  );
