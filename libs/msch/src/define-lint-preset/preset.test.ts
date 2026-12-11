import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";

import { lint } from "./preset.ts";

/** @hime5 msch.test.preset.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2281 Section 4";

/** @hime5 msch.test.preset.cases */
const CASES = [{ rule: "effecttsgo/missing-pipeable-signature", expected: "off" }];

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

/** @hime5 msch.test.preset.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

const checkField = ({ observations, checkpoint, law, expected }: FieldCheck): Verdict =>
  differs(checkpoint, law, observedAt(observations, checkpoint), expected) ?? pass;

oracleProperty({
  id: "msch.define-lint-preset.lint-missing-pipeable-signature",
  owns: ["src/define-lint-preset/preset.ts#lint"],
  law: {
    statement:
      "The shared lint preset keeps effecttsgo/missing-pipeable-signature turned off so exported Effect UI components are not falsely flagged.",
    authority: AUTHORITY,
    limits: "Checks the static lint preset rule table.",
  },
  histories: {
    enumerated: CASES,
  },
  model: (plan) => plan.expected,
  driver: (_plan, observe) => {
    observe("setting", lint.rules["effecttsgo/missing-pipeable-signature"]);
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "setting",
      law: "missing-pipeable-signature is off",
      expected,
    }),
});
