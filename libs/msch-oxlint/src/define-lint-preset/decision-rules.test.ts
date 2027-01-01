import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option, Predicate, pipe } from "effect";

import decisionPlugin from "./decision-rules.ts";
import { decisionRules } from "./lint.config.ts";
import { lint } from "./preset.ts";

/** @hime5 msch.test.decision-rules.authority */
const AUTHORITY = "libs/msch/src/define-lint-preset/decision-rules.ts and repository#2281";

/** @hime5 msch.test.decision-rules.plans */
const PLANS = pipe(
  ["read-structure-not-pattern", "no-silent-fallback", "no-legacy-support", "concept-value-misuse"],
  Arr.map((ruleId) => ({
    pluginName: "stack",
    ruleId,
    fullRuleName: `stack/${ruleId}`,
    testExcludeGlob: "**/*.test.ts",
    boilerplateRule: "msch-lint/no-boilerplate-regex" as const,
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
  id: "msch.define-lint-preset.decision-rules-contract",
  owns: [
    "src/define-lint-preset/lint.config.ts#decisionRules",
    "src/define-lint-preset/preset.ts#lint",
  ],
  law: {
    statement:
      "The stack decision plugin registers read-structure-not-pattern, no-silent-fallback, no-legacy-support and concept-value-misuse, enables each as error on production files only (excluding **/*.test.ts in the lint preset override), and enables msch-lint/no-boilerplate-regex as error by default.",
    authority: AUTHORITY,
    limits: "Evaluated against the exported stack decision plugin, decisionRules, and lint preset.",
  },
  histories: {
    enumerated: PLANS,
  },
  model: (plan) => ({
    pluginName: plan.pluginName,
    hasRuleInPlugin: true,
    decisionRuleSeverity: "error",
    hasDecisionOverride: true,
    excludesTestFiles: true,
    boilerplateRuleSeverity: "error",
  }),
  driver: (plan, observe) => {
    const decisionOverride = pipe(
      lint.overrides,
      Arr.findFirst((override) => plan.fullRuleName in override.rules),
    );
    const excludeFiles: readonly string[] = pipe(
      decisionOverride,
      Option.flatMap((override): Option.Option<readonly string[]> => {
        if ("excludeFiles" in override && Arr.isArray(override.excludeFiles)) {
          return Option.some(pipe(override.excludeFiles, Arr.filter(Predicate.isString)));
        }
        return Option.none();
      }),
      Option.getOrElse((): readonly string[] => []),
    );
    observe("pluginName", decisionPlugin.meta.name);
    observe("hasRuleInPlugin", plan.ruleId in decisionPlugin.rules);
    observe("decisionRuleSeverity", decisionRules[plan.fullRuleName]);
    observe("hasDecisionOverride", Option.isSome(decisionOverride));
    observe("excludesTestFiles", Arr.contains(excludeFiles, plan.testExcludeGlob));
    observe("boilerplateRuleSeverity", lint.rules[plan.boilerplateRule]);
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
      checkField({
        observations,
        checkpoint: "decisionRuleSeverity",
        law: "decision rule enabled as error",
        expected: expected.decisionRuleSeverity,
      }),
      checkField({
        observations,
        checkpoint: "hasDecisionOverride",
        law: "lint preset defines override for decision rules",
        expected: expected.hasDecisionOverride,
      }),
      checkField({
        observations,
        checkpoint: "excludesTestFiles",
        law: "decision rules override excludes test files",
        expected: expected.excludesTestFiles,
      }),
      checkField({
        observations,
        checkpoint: "boilerplateRuleSeverity",
        law: "no-boilerplate-regex enabled as error by default",
        expected: expected.boilerplateRuleSeverity,
      }),
    ]),
});
