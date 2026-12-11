import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";

import { exportTargetsOf } from "./export-targets.ts";

/** @hime5 msch.test.export-targets.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2281 Section 4";

/** @hime5 msch.test.export-targets.cases */
const CASES: readonly { readonly exportsField: unknown; readonly expected: readonly string[] }[] = [
  {
    exportsField: {
      ".": { types: "./dist/index.d.mts", default: "./dist/index.mjs" },
      "./node": { import: { types: "./dist/node.d.mts", default: "./dist/node.mjs" } },
      "./cli": "./dist/cli.mjs",
      "./package.json": "./package.json",
    },
    expected: [
      "./dist/index.d.mts",
      "./dist/index.mjs",
      "./dist/node.d.mts",
      "./dist/node.mjs",
      "./dist/cli.mjs",
      "./package.json",
    ],
  },
  {
    exportsField: { "./presets/*": "./presets/*", ".": "./index.js" },
    expected: ["./index.js"],
  },
  {
    exportsField: "./dist/index.js",
    expected: ["./dist/index.js"],
  },
  {
    exportsField: { ".": ["./dist/a.js", "./dist/b.js"] },
    expected: ["./dist/a.js", "./dist/b.js"],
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

/** @hime5 msch.test.export-targets.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

const checkField = ({ observations, checkpoint, law, expected }: FieldCheck): Verdict =>
  differs(checkpoint, law, observedAt(observations, checkpoint), expected) ?? pass;

oracleProperty({
  id: "msch.publish-workspace.export-targets-of",
  owns: ["src/publish-workspace/export-targets.ts#exportTargetsOf"],
  law: {
    statement:
      "exportTargetsOf collects every concrete file target through nested condition maps, strings, and fallback arrays while skipping wildcard subpath patterns.",
    authority: AUTHORITY,
    limits: "Evaluated on enumerated package.json exports shapes.",
  },
  histories: {
    enumerated: CASES,
  },
  model: (plan) => plan.expected,
  driver: (plan, observe) => {
    observe("targets", exportTargetsOf(plan.exportsField));
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "targets",
      law: "exportTargetsOf extracts concrete export paths",
      expected,
    }),
});
