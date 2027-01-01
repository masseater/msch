import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr } from "effect";

import { boundariesOf, refusalsOf } from "./fallow.config.ts";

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
    workspaces: ["libs/a", "plugins/b"],
    expected: {
      boundaries: {
        zones: [
          { name: "tests", patterns: ["**/*.test.*", "**/*.test.*.*"] },
          { name: "libs", patterns: ["libs/**"] },
          { name: "plugins", patterns: ["plugins/**"], autoDiscover: ["plugins"] },
        ],
        rules: [
          { from: "libs", allow: [] },
          { from: "plugins", allow: ["libs"] },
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

/** @hime5 msch.test.fallow-config.refusal-cases */
const REFUSAL_CASES = [
  {
    own: {
      production: true,
      entry: ["scripts/*.ts"],
      ignoreDependencies: ["left-pad"],
      overrides: [{ files: ["src/wire.ts"], rules: { "unused-enum-member": "off" } }],
      rules: { "coverage-gaps": "off", "unused-file": "error", "long-file": "warn" },
    },
    expected: [
      "production",
      "entry",
      "ignoreDependencies",
      "overrides",
      'rules["coverage-gaps"]',
      'rules["unused-file"]',
      'rules["long-file"]',
    ],
  },
  {
    own: {
      rules: { "private-type-leak": "error" },
      bannedDependencies: [{ name: "left-pad" }],
      rulePacks: ["rules/own.json"],
    },
    expected: [],
  },
];

oracleProperty({
  id: "msch.define-lint-preset.refusals-of",
  owns: ["src/define-lint-preset/fallow.config.ts#refusalsOf"],
  law: {
    statement:
      "refusalsOf names every fallow setting of a repository that leaves something out of the check, loosens a rule or repeats msch, and none that only adds a rule.",
    authority: "libs/msch/AGENTS.md: a repository does not turn off what msch checks",
    limits: "Evaluated on enumerated settings that msch refuses and settings that it accepts.",
  },
  histories: {
    enumerated: REFUSAL_CASES,
  },
  model: (plan) => plan.expected,
  driver: (plan, observe) => {
    observe(
      "result",
      Arr.map(refusalsOf(plan.own), ({ path }) => path),
    );
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "result",
      law: "refusalsOf names the refused fallow settings",
      expected,
    }),
});
