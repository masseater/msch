import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option } from "effect";
import { array, constantFrom, record } from "fast-check";

import { lineOfQuote } from "./index.ts";

/** @hime5 msch.test.quote-line.runs */
const RUNS = 100;

/** @hime5 msch.test.quote-line.zero */
const ZERO = 0;

/** @hime5 msch.test.quote-line.one */
const ONE = 1;

/** @hime5 msch.test.quote-line.max-lines */
const MAX_LINES = 5;

/** @hime5 msch.test.quote-line.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 msch.test.quote-line.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2281 Section 4";

/** @hime5 msch.test.quote-line.prefix-lines */
const PREFIX_LINES: readonly string[] = ["# Title", "", "First rule.", "Context line."];

/** @hime5 msch.test.quote-line.quotes */
const QUOTES: readonly string[] = ["TARGET_ONE", "TARGET_TWO\nNEXT_LINE", "UNIQUE_PHRASE"];

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const checkResult = (
  observations: readonly Observation[],
  law: string,
  expected: unknown,
): Verdict => differs("result", law, observedAt(observations, "result"), expected) ?? pass;

/** @hime5 msch.test.quote-line.prefix-arb */
const prefixArb = array(constantFrom(...PREFIX_LINES), { minLength: ZERO, maxLength: MAX_LINES });

oracleProperty({
  id: "msch.quote-line.starting-line-and-rejection",
  owns: ["src/quote-line/index.ts#lineOfQuote"],
  law: {
    statement:
      "lineOfQuote returns the 1-based starting line of the first exact occurrence of a non-empty quote (even when spanning lines) and Option.none for empty or absent quotes.",
    authority: AUTHORITY,
    limits:
      "Evaluated on finite multi-line texts where the target quote is disjoint from prefix lines.",
  },
  histories: {
    arbitrary: record({
      prefix: prefixArb,
      quote: constantFrom(...QUOTES),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    foundLine: plan.prefix.length + ONE,
    emptyResult: ZERO,
    missingResult: ZERO,
  }),
  driver: (plan, observe) => {
    const text = Arr.join([...plan.prefix, plan.quote, "trailing"], "\n");
    const lineOrZero = (quote: string): number =>
      Option.getOrElse(lineOfQuote({ text, quote }), () => ZERO);
    observe("result", {
      foundLine: lineOrZero(plan.quote),
      emptyResult: lineOrZero(""),
      missingResult: lineOrZero("ABSENT_SENTINEL"),
    });
  },
  check: (_plan, observations, expected) =>
    checkResult(observations, "lineOfQuote line index and rejection", expected),
});
