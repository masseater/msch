import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";

import { declarationTargetsOf, exportTargetsOf } from "./export-targets.ts";

/** @hime5 msch.test.export-targets.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2281 Section 4";

/** @hime5 msch.test.export-targets.cases */
const CASES: readonly {
  readonly exportsField: unknown;
  readonly targets: readonly string[];
  readonly declarations: readonly string[];
}[] = [
  {
    exportsField: {
      ".": { types: "./dist/index.d.mts", default: "./dist/index.mjs" },
      "./node": { import: { types: "./dist/node.d.mts", default: "./dist/node.mjs" } },
      "./cli": "./dist/cli.mjs",
      "./package.json": "./package.json",
    },
    targets: [
      "./dist/index.d.mts",
      "./dist/index.mjs",
      "./dist/node.d.mts",
      "./dist/node.mjs",
      "./dist/cli.mjs",
      "./package.json",
    ],
    declarations: ["./dist/cli.d.mts"],
  },
  {
    exportsField: { "./presets/*": "./presets/*", ".": "./index.js" },
    targets: ["./index.js"],
    declarations: ["./index.d.ts"],
  },
  {
    exportsField: "./dist/index.js",
    targets: ["./dist/index.js"],
    declarations: ["./dist/index.d.ts"],
  },
  {
    exportsField: { ".": ["./dist/a.js", "./dist/b.js"] },
    targets: ["./dist/a.js", "./dist/b.js"],
    declarations: ["./dist/a.d.ts", "./dist/b.d.ts"],
  },
  {
    exportsField: {
      ".": {
        import: "./dist/index.mjs",
        require: { types: "./dist/index.d.cts", default: "./dist/index.cjs" },
      },
      "./old": { require: "./dist/old.cjs" },
      "./styles.css": "./dist/styles.css",
    },
    targets: [
      "./dist/index.mjs",
      "./dist/index.d.cts",
      "./dist/index.cjs",
      "./dist/old.cjs",
      "./dist/styles.css",
    ],
    declarations: ["./dist/index.d.mts", "./dist/old.d.cts"],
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

const combineVerdicts = (verdicts: readonly Verdict[]): Verdict => {
  for (const verdict of verdicts) {
    if (verdict.kind === "violation") {
      return verdict;
    }
  }
  return pass;
};

oracleProperty({
  id: "msch.publish-workspace.export-targets-of",
  owns: [
    "src/publish-workspace/publish-npm/export-targets.ts#exportTargetsOf",
    "src/publish-workspace/publish-npm/export-targets.ts#declarationTargetsOf",
  ],
  law: {
    statement:
      "exportTargetsOf collects every concrete file target through nested condition maps, strings, and fallback arrays while skipping wildcard subpath patterns. declarationTargetsOf names the declaration file that TypeScript looks for beside each JavaScript target, except where a types condition names it.",
    authority: AUTHORITY,
    limits: "Evaluated on enumerated package.json exports shapes.",
  },
  histories: {
    enumerated: CASES,
  },
  model: ({ targets, declarations }) => ({ targets, declarations }),
  driver: (plan, observe) => {
    observe("targets", exportTargetsOf(plan.exportsField));
    observe("declarations", declarationTargetsOf(plan.exportsField));
  },
  check: (_plan, observations, expected) =>
    combineVerdicts([
      checkField({
        observations,
        checkpoint: "targets",
        law: "exportTargetsOf extracts concrete export paths",
        expected: expected.targets,
      }),
      checkField({
        observations,
        checkpoint: "declarations",
        law: "declarationTargetsOf names the declaration of every untyped JavaScript target",
        expected: expected.declarations,
      }),
    ]),
});
