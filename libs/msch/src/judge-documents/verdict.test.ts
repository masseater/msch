import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr } from "effect";
import { array, constantFrom, integer, record } from "fast-check";

import { textOfLine } from "./verdict.ts";

/** @hime5 msch.test.verdict.runs */
const RUNS = 100;

/** @hime5 msch.test.verdict.zero */
const ZERO = 0;

/** @hime5 msch.test.verdict.one */
const ONE = 1;

/** @hime5 msch.test.verdict.max-lines */
const MAX_LINES = 8;

/** @hime5 msch.test.verdict.max-line-length */
const MAX_LINE_LENGTH = 20;

/** @hime5 msch.test.verdict.max-query-line */
const MAX_QUERY_LINE = 12;

/** @hime5 msch.test.verdict.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 msch.test.verdict.authority */
const AUTHORITY = "libs/msch/src/judge-documents/verdict.ts and repository#2281";

/** @hime5 msch.test.verdict.line-chars */
const LINE_CHARS: readonly string[] = ["a", "b", "c", " ", "#", ":", ".", "1", "-"];

/** @hime5 msch.test.verdict.line-arb */
const lineArb = array(constantFrom(...LINE_CHARS), {
  minLength: ZERO,
  maxLength: MAX_LINE_LENGTH,
}).map((chars) => Arr.join(chars, ""));

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const lineAt = (lines: readonly string[], line: number): string => {
  const index = line - ONE;
  if (index >= ZERO && index < lines.length) {
    return lines[index] ?? "";
  }
  return "";
};

oracleProperty({
  id: "msch.judge-documents.text-of-line",
  owns: ["src/judge-documents/verdict.ts#textOfLine"],
  law: {
    statement:
      "textOfLine returns the one-based line of a newline-delimited string, and returns the empty string when the requested line number is out of range.",
    authority: AUTHORITY,
    limits: "Evaluated on finite ASCII lines separated by LF and line indices from 0 to 12.",
  },
  histories: {
    arbitrary: record({
      lines: array(lineArb, { minLength: ONE, maxLength: MAX_LINES }),
      line: integer({ min: ZERO, max: MAX_QUERY_LINE }),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    lineText: lineAt(plan.lines, plan.line),
  }),
  driver: (plan, observe) => {
    const text = Arr.join(plan.lines, "\n");
    observe("lineText", textOfLine({ text, line: plan.line }));
  },
  check: (_plan, observations, expected): Verdict =>
    differs(
      "lineText",
      "one-based line extraction",
      observedAt(observations, "lineText"),
      expected.lineText,
    ) ?? pass,
});
