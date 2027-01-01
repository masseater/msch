import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";

import { withDifferingLines } from "./differing-lines.ts";

/** @hime5 msch.test.differing-lines.authority */
const AUTHORITY = "node:util diff and libs/msch/src/differing-lines.ts";

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

oracleProperty({
  id: "msch.differing-lines.marks-each-side",
  owns: ["src/differing-lines/differing-lines.ts#withDifferingLines"],
  law: {
    statement:
      "withDifferingLines appends lines only the repository has marked with + and lines only msch expects marked with -, and leaves a message alone when nothing differs.",
    authority: AUTHORITY,
    limits: "Checked on one changed line between two equal lines and on equal texts.",
  },
  histories: {
    enumerated: [{ actual: "a\nb\nc", expected: "a\nx\nc", message: "drift." }],
  },
  model: (plan): { readonly changed: string; readonly unchanged: string } => ({
    changed: `${plan.message} The lines that differ, + for what the repository has and - for what msch expects:\n+ b\n- x`,
    unchanged: plan.message,
  }),
  driver: (plan, observe) => {
    observe("changed", withDifferingLines(plan.message, plan.actual, plan.expected));
    observe("unchanged", withDifferingLines(plan.message, plan.actual, plan.actual));
  },
  check: (_plan, observations, expected) =>
    differs(
      "changed",
      "the changed message",
      observedAt(observations, "changed"),
      expected.changed,
    ) ??
    differs(
      "unchanged",
      "an unchanged message",
      observedAt(observations, "unchanged"),
      expected.unchanged,
    ) ??
    pass,
});
