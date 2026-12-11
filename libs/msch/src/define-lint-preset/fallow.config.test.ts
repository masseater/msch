import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";

import { boundariesOf } from "./fallow.config.ts";

/** @hime5 msch.test.fallow-config.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2281 Section 4";

/** @hime5 msch.test.fallow-config.cases */
const CASES = [
  {
    workspaces: ["libs/a", "tools/b", "libs/c", "docs/d"],
    expected: {
      boundaries: {
        zones: [
          { name: "tests", patterns: ["**/*.test.*", "**/*.test.*.*"] },
          { name: "libs", patterns: ["libs/**"] },
          { name: "tools", patterns: ["tools/**"], autoDiscover: ["tools"] },
        ],
        rules: [
          { from: "libs", allow: [] },
          { from: "tools", allow: ["libs"] },
        ],
      },
    },
  },
  {
    workspaces: ["docs/d"],
    expected: {},
  },
];

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

/** @hime5 msch.test.fallow-config.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

const checkField = ({ observations, checkpoint, law, expected }: FieldCheck): Verdict =>
  differs(checkpoint, law, observedAt(observations, checkpoint), expected) ?? pass;

oracleProperty({
  id: "msch.define-lint-preset.boundaries-of",
  owns: ["src/define-lint-preset/fallow.config.ts#boundariesOf"],
  law: {
    statement:
      "boundariesOf derives fallow boundary zones and rules only for known workspace groups present in the repository, returning an empty object when none are present.",
    authority: AUTHORITY,
    limits: "Evaluated on enumerated representative workspace path sets.",
  },
  histories: {
    enumerated: CASES,
  },
  model: (plan) => plan.expected,
  driver: (plan, observe) => {
    observe("result", boundariesOf(plan.workspaces));
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "result",
      law: "boundariesOf derives zones for workspace groups",
      expected,
    }),
});
