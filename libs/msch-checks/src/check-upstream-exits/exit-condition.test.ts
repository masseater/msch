import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option } from "effect";
import { boolean, constantFrom, integer, record } from "fast-check";

import { describeCondition, exitTextOf, parseCondition } from "./exit-condition.ts";

/** @hime5 msch.test.exit-condition.runs */
const RUNS = 100;

/** @hime5 msch.test.exit-condition.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.exit-condition.at-least */
const AT_LEAST = 1;

/** @hime5 msch.test.exit-condition.max-issue */
const MAX_ISSUE = 999;

/** @hime5 msch.test.exit-condition.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.exit-condition.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2281 Section 4";

/** @hime5 msch.test.exit-condition.packages */
const PACKAGES: readonly string[] = ["pkg", "@tanstack/intent", "capnp-es"];

/** @hime5 msch.test.exit-condition.invalid-inputs */
const INVALID_INPUTS: readonly string[] = [
  "when upstream fixes it",
  "npm:pkg@not a range",
  "npm:pkg allows dep",
  "npm:pkg drops dep@1",
  "github:owner/repo#0",
  "unused || later",
];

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

const roundTrip = (text: string): readonly string[] | "invalid" =>
  Option.match(parseCondition(text), {
    onNone: () => "invalid",
    onSome: Arr.map(describeCondition),
  });

const commentFor = (withHash: boolean): string => {
  if (withHash) {
    return "# exit: unused";
  }
  return " exit: unused";
};

oracleProperty({
  id: "msch.exit-condition.parse-describe-roundtrip-and-rejection",
  owns: [
    "src/check-upstream-exits/exit-condition.ts#parseCondition",
    "src/check-upstream-exits/exit-condition.ts#describeCondition",
    "src/check-upstream-exits/exit-condition.ts#exitTextOf",
  ],
  law: {
    statement:
      "parseCondition + describeCondition round-trips valid unused, published, declares (drops/allows/requires), and disjunction conditions, rejects malformed or prose inputs, and exitTextOf extracts conditions after '# exit:' or ' exit:' while ignoring plain comments.",
    authority: AUTHORITY,
    limits: "Evaluated on generated package names, positive issue numbers, and malformed forms.",
  },
  histories: {
    arbitrary: record({
      pkg: constantFrom(...PACKAGES),
      issue: integer({ min: AT_LEAST, max: MAX_ISSUE }),
      invalid: constantFrom(...INVALID_INPUTS),
      withHash: boolean(),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    unused: ["unused"],
    published: [`npm:${plan.pkg}@>=1.0.0`],
    drops: [`npm:${plan.pkg} drops typescript`],
    allows: [`npm:${plan.pkg} allows typescript@>=7`],
    requires: ["crate:tao requires gtk@>=0.19"],
    disjunction: [`github:owner/repo#${String(plan.issue)}`, `npm:${plan.pkg}@>1.0.0`],
    invalid: "invalid",
    extracted: "unused",
    plainComment: "none",
  }),
  driver: (plan, observe) => {
    const comment = commentFor(plan.withHash);
    observe("result", {
      unused: roundTrip("unused"),
      published: roundTrip(`npm:${plan.pkg}@>=1.0.0`),
      drops: roundTrip(`npm:${plan.pkg} drops typescript`),
      allows: roundTrip(`npm:${plan.pkg} allows typescript@>=7`),
      requires: roundTrip("crate:tao requires gtk@>=0.19"),
      disjunction: roundTrip(`github:owner/repo#${String(plan.issue)} || npm:${plan.pkg}@>1.0.0`),
      invalid: roundTrip(plan.invalid),
      extracted: Option.getOrElse(exitTextOf(comment), () => "none"),
      plainComment: Option.getOrElse(exitTextOf("# pinned for now"), () => "none"),
    });
  },
  check: (_plan, observations, expected) =>
    checkResult(observations, "exit-condition parse/describe round-trip and rejection", expected),
});
