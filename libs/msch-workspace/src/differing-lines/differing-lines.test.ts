import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";

import { differingLines, withDifferingLines } from "./index.ts";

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
  owns: [
    "src/differing-lines/index.ts#differingLines",
    "src/differing-lines/index.ts#withDifferingLines",
  ],
  law: {
    statement:
      "differingLines marks the lines only the repository has with + and the lines only msch expects with -, and withDifferingLines leaves a message alone when nothing differs.",
    authority: AUTHORITY,
    limits: "Checked on one changed line between two equal lines and on equal texts.",
  },
  histories: {
    enumerated: [{ actual: "a\nb\nc", expected: "a\nx\nc", message: "drift." }],
  },
  model: (plan): { readonly lines: readonly string[]; readonly unchanged: string } => ({
    lines: ["+ b", "- x"],
    unchanged: plan.message,
  }),
  driver: (plan, observe) => {
    observe("lines", differingLines(plan.actual, plan.expected));
    observe("unchanged", withDifferingLines(plan.message, plan.actual, plan.actual));
  },
  check: (_plan, observations, expected) =>
    differs("lines", "the differing lines", observedAt(observations, "lines"), expected.lines) ??
    differs(
      "unchanged",
      "an unchanged message",
      observedAt(observations, "unchanged"),
      expected.unchanged,
    ) ??
    pass,
});
