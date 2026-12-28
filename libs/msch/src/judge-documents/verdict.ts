import { Array as Arr, Option, Schema, String as Str, pipe } from "effect";

/** @hime5 msch.verdict.line-break */
const LINE_BREAK = "\n";

/** @hime5 msch.verdict.first-line */
const FIRST_LINE = 1;

/** @hime5 msch.verdict.violation */
const Violation = Schema.Struct({
  status: Schema.Literal("violation"),
  line: Schema.Int,
  quote: Schema.String,
  reason: Schema.String,
});

/** @hime5 msch.verdict.pass */
const Pass = Schema.Struct({ status: Schema.Literal("pass") });

/** @hime5 msch.verdict.unknown */
const Unknown = Schema.Struct({ status: Schema.Literal("unknown"), reason: Schema.String });

/**
 * @hime5 msch.verdict.decided-verdict-schema
 * @internal
 */
export const DecidedVerdictSchema = Schema.Union([Violation, Pass]);

/** @internal */
export type DecidedVerdict = typeof DecidedVerdictSchema.Type;

/**
 * @hime5 msch.judge-documents.document-verdict
 * @internal
 */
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
