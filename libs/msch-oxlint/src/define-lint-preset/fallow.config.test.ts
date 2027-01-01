import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";

import { boundariesOf, repeatsOf } from "./fallow.config.ts";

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

/** @hime5 msch.test.fallow-config.derived */
const DERIVED = [boundariesOf(["libs/a", "apps/b"]), { entry: ["apps/b/alchemy.run.ts"] }];

/** @hime5 msch.test.fallow-config.repeat-cases */
const REPEAT_CASES = [
  {
    own: {
      production: true,
      entry: ["*/*/bin/*.ts", "apps/b/alchemy.run.ts", "scripts/*.ts"],
      dynamicallyLoaded: ["**/*.d.*.ts"],
      ignoreDependencies: ["publint", "left-pad", "@effect/language-service"],
      typeAware: { apiEntryPoints: ["vite.config.ts", "docs.config.ts"] },
      boundaries: {
        zones: [
          { name: "libs", patterns: ["libs/**"] },
          { name: "docs", patterns: ["docs/**"] },
        ],
        rules: [{ from: "libs", allow: [] }],
      },
      framework: [
        { name: "alchemy-stacks", enablers: ["alchemy"], entryPoints: ["alchemy.*.ts"] },
        { name: "vite-plus", enablers: ["vite-plus"], entryPoints: ["vite.config.ts"] },
        {
          name: "plover",
          enablers: ["effect"],
          alwaysUsed: ["src/styles.css", "src/theme.css"],
        },
        { name: "skills-ref", enablers: ["vite-plus"], toolingDependencies: ["skills-ref"] },
      ],
      rules: { "unused-file": "error", "private-type-leak": "error" },
      overrides: [
        { files: ["**/generated/**"], rules: { "unused-enum-member": "off" } },
        { files: ["src/wire.ts"], rules: { "unused-enum-member": "off" } },
      ],
    },
    expected: [
      { path: "production", value: true },
      { path: "entry", value: "*/*/bin/*.ts" },
      { path: "entry", value: "apps/b/alchemy.run.ts" },
      { path: "dynamicallyLoaded", value: "**/*.d.*.ts" },
      { path: "ignoreDependencies", value: "@effect/language-service" },
      { path: "typeAware.apiEntryPoints", value: "vite.config.ts" },
      { path: "rules.unused-file", value: "error" },
      { path: "boundaries.rules", value: { from: "libs", allow: [] } },
      { path: "framework.alchemy-stacks.entryPoints", value: "alchemy.*.ts" },
      { path: "framework.vite-plus.enablers", value: "vite-plus" },
      { path: "framework.vite-plus.entryPoints", value: "vite.config.ts" },
      { path: "framework.plover.alwaysUsed", value: "src/styles.css" },
      { path: "boundaries.zones", value: "libs" },
      { path: "ignoreDependencies", value: "publint" },
      {
        path: "overrides",
        value: { files: ["**/generated/**"], rules: { "unused-enum-member": "off" } },
      },
    ],
  },
  {
    own: {
      production: false,
      entry: ["plugins/*/related-skills/*.ts"],
      ignorePatterns: ["plugins/*/skills/*/assets/**"],
      ignoreDependencies: ["claude-desktop"],
      framework: [
        { name: "skills-ref", enablers: ["vite-plus"], toolingDependencies: ["skills-ref"] },
      ],
      overrides: [
        {
          files: ["**/generated/**"],
          rules: { "unused-enum-member": "off", "unused-class-member": "off" },
        },
      ],
      regression: { enabled: true },
    },
    expected: [],
  },
];

oracleProperty({
  id: "msch.define-lint-preset.repeats-of",
  owns: ["src/define-lint-preset/fallow.config.ts#repeatsOf"],
  law: {
    statement:
      "repeatsOf lists every value, list element and override that a repository or workspace fallow setting adds although msch's preset or the settings msch derives already hold it, and nothing that they do not hold.",
    authority: "libs/msch/src/define-lint-preset/fallow.config.ts and repository#2411 F",
    limits: "Evaluated on enumerated settings that repeat and settings that do not.",
  },
  histories: {
    enumerated: REPEAT_CASES,
  },
  model: (plan) => plan.expected,
  driver: (plan, observe) => {
    observe("result", repeatsOf(DERIVED, [plan.own]));
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "result",
      law: "repeatsOf lists the repeated fallow settings",
      expected,
    }),
});
