import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, pipe } from "effect";

import { boundariesOf, exclusionsIn, refusalsOf } from "./dead-code.ts";

/** @hime5 msch.test.dead-code.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2281 Section 4";

/** @hime5 msch.test.dead-code.cases */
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

/** @hime5 msch.test.dead-code.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

const checkField = ({ observations, checkpoint, law, expected }: FieldCheck): Verdict =>
  differs(checkpoint, law, observedAt(observations, checkpoint), expected) ?? pass;

oracleProperty({
  id: "msch.dead-code.boundaries-of",
  owns: ["src/dead-code/dead-code.ts#boundariesOf"],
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

/** @hime5 msch.test.dead-code.refusal-cases */
const REFUSAL_CASES = [
  {
    own: {
      production: true,
      entry: ["scripts/*.ts"],
      ignoreDependencies: ["left-pad"],
      overrides: [{ files: ["src/wire.ts"], rules: { "unused-enum-member": "off" } }],
    },
    expected: ["production", "entry", "ignoreDependencies", "overrides"],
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
  id: "msch.dead-code.refusals-of",
  owns: ["src/dead-code/dead-code.ts#refusalsOf"],
  law: {
    statement:
      "refusalsOf names every fallow setting of a repository that leaves something out of the check or changes what msch decides, and none that adds a rule, a banned dependency or a rule pack.",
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

const filesWith = (names: readonly string[]): readonly string[] => [
  "libs/a/src/index.ts",
  "docs/guide.md",
  ...names,
];

/** @hime5 msch.test.dead-code.exclusion-cases */
const EXCLUSION_CASES = [
  {
    added: ["libs/a/generated/notes.txt"],
    expected: { dependencies: ["@effect/language-service"], ignored: [], generated: [] },
  },
  {
    added: ["libs/a/src/generated/table.ts"],
    expected: {
      dependencies: ["@effect/language-service"],
      ignored: [],
      generated: ["**/generated/**"],
    },
  },
  {
    added: ["libs/a/upstream/copied.ts", "plugins/p/.claude-plugin/types/claude-code.d.ts"],
    expected: {
      dependencies: ["@effect/language-service", "claude-code"],
      ignored: ["**/upstream/**", "**/.claude-plugin/types/**"],
      generated: [],
    },
  },
];

oracleProperty({
  id: "msch.dead-code.exclusions-in",
  owns: ["src/dead-code/dead-code.ts#exclusionsIn"],
  law: {
    statement:
      "exclusionsIn leaves out only the copied and generated files that the repository holds, because fallow reports a setting that matches nothing.",
    authority: AUTHORITY,
    limits: "Evaluated on enumerated lists of files.",
  },
  histories: {
    enumerated: EXCLUSION_CASES,
  },
  model: (plan) => ({
    dependencies: plan.expected.dependencies,
    ignored: plan.expected.ignored,
    exports: pipe(
      plan.expected.generated,
      Arr.map((file) => ({ file, exports: ["*"] })),
    ),
    health: plan.expected.generated,
    duplication: plan.expected.generated,
  }),
  driver: (plan, observe) => {
    const found = exclusionsIn(filesWith(plan.added));
    observe("result", {
      dependencies: found.ignoreDependencies,
      ignored: found.ignorePatterns,
      exports: found.ignoreExports,
      health: found.health.ignore,
      duplication: found.duplication.ignore,
    });
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "result",
      law: "exclusionsIn names only what is there",
      expected,
    }),
});
