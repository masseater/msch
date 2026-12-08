import { Array as Arr, Option, Schema, String as Str, pipe } from "effect";

/**
 * Separator the judged text is split on to find a line.
 * @hime5 msch.verdict.line-break
 */
const LINE_BREAK = "\n";

/**
 * Number of the first line, since verdict lines count from one.
 * @hime5 msch.verdict.first-line
 */
const FIRST_LINE = 1;

/** Answer that the file breaks the rule, with the line, the quoted text and the reason. */
const Violation = Schema.Struct({
  status: Schema.Literal("violation"),
  line: Schema.Int,
  quote: Schema.String,
  reason: Schema.String,
});

/** Answer that the file follows the rule. */
const Pass = Schema.Struct({ status: Schema.Literal("pass") });

/** Answer that the judge could not decide, with the reason. */
const Unknown = Schema.Struct({ status: Schema.Literal("unknown"), reason: Schema.String });

/**
 * Schema of a judge's answer that settles the question, either a violation or a pass.
 * @internal
 */
export const DecidedVerdictSchema = Schema.Union([Violation, Pass]);

/**
 * A judge's answer that settles the question, either a violation or a pass.
 * @internal
 */
export type DecidedVerdict = typeof DecidedVerdictSchema.Type;

/**
 * Any answer of a judge, including that it could not decide.
 * @internal
 */
export type Verdict = DecidedVerdict | typeof Unknown.Type;

/**
 * Builds an undecided answer that records why the judge could not decide.
 * @internal
 */
export const unknownBecause = (reason: string): Verdict => ({ status: "unknown", reason });

/**
 * Tells whether a judge settled the question rather than giving up.
 * @internal
 */
export const isDecided = (verdict: Verdict): verdict is DecidedVerdict =>
  verdict.status !== "unknown";

/**
 * Reads one line of a judged file by its one-based number, empty when the file is shorter.
 * @internal
 */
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
