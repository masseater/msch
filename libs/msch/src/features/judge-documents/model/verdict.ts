import { Array as Arr, Option, Schema, String as Str, pipe } from "effect";

/** @hime5 msch.verdict.line-break Separator the judged text is split on to find a line. */
const LINE_BREAK = "\n";

/** @hime5 msch.verdict.first-line Number of the first line, since verdict lines count from one. */
const FIRST_LINE = 1;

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
