import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, pipe } from "effect";

import { decisionPlugin } from "./index.ts";

/** @hime5 msch.test.decision-rules.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2281";

/** @hime5 msch.test.decision-rules.plans */
const PLANS = pipe(
  ["read-structure-not-pattern", "no-silent-fallback", "no-legacy-support"],
  Arr.map((ruleId) => ({
    pluginName: "stack",
    ruleId,
  })),
);

/** @hime5 msch.test.decision-rules.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const checkField = ({ observations, checkpoint, law, expected }: FieldCheck): Verdict =>
  differs(checkpoint, law, observedAt(observations, checkpoint), expected) ?? pass;

const combineVerdicts = (verdicts: readonly Verdict[]): Verdict => {
  for (const verdict of verdicts) {
    if (verdict.kind === "violation") {
      return verdict;
    }
  }
  return pass;
};

oracleProperty({
  id: "msch.decision-questions.decision-plugin",
  owns: ["src/decision-questions/decision-rules.ts#decisionPlugin"],
  law: {
    statement:
      "The stack decision plugin registers read-structure-not-pattern, no-silent-fallback and no-legacy-support.",
    authority: AUTHORITY,
    limits: "Evaluated against the exported stack decision plugin.",
  },
  histories: {
    enumerated: PLANS,
  },
  model: (plan) => ({ pluginName: plan.pluginName, hasRuleInPlugin: true }),
  driver: (plan, observe) => {
    observe("pluginName", decisionPlugin.meta.name);
    observe("hasRuleInPlugin", plan.ruleId in decisionPlugin.rules);
  },
  check: (_plan, observations, expected) =>
    combineVerdicts([
      checkField({
        observations,
        checkpoint: "pluginName",
        law: "decision plugin meta name",
        expected: expected.pluginName,
      }),
      checkField({
        observations,
        checkpoint: "hasRuleInPlugin",
        law: "rule registered in decision plugin",
        expected: expected.hasRuleInPlugin,
      }),
    ]),
});
