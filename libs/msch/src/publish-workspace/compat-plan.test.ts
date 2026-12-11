import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";

import { touchedBy } from "./compat-plan.ts";

/** @hime5 msch.test.compat-plan.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2281 Section 4";

/** @hime5 msch.test.compat-plan.reaches */
const REACHES = [
  { workspace: "libs/msch", closure: ["libs/msch", "libs/node-repo"] },
  { workspace: "libs/msch-extra", closure: ["libs/msch-extra"] },
  { workspace: "libs/node-repo", closure: ["libs/node-repo"] },
];

/** @hime5 msch.test.compat-plan.all */
const ALL = ["libs/msch", "libs/msch-extra", "libs/node-repo"];

/** @hime5 msch.test.compat-plan.cases */
const CASES = [
  {
    changed: ["libs/msch/src/cli.ts", ".github/workflows/verify.yml"],
    expected: ["libs/msch"],
  },
  {
    changed: ["libs/node-repo/src/process.ts"],
    expected: ["libs/msch", "libs/node-repo"],
  },
  {
    changed: ["pnpm-lock.yaml"],
    expected: ALL,
  },
  {
    changed: ["vite.config.ts"],
    expected: ALL,
  },
  {
    changed: ["AGENTS.md", "docs/a.md"],
    expected: [],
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

/** @hime5 msch.test.compat-plan.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

const checkField = ({ observations, checkpoint, law, expected }: FieldCheck): Verdict =>
  differs(checkpoint, law, observedAt(observations, checkpoint), expected) ?? pass;

oracleProperty({
  id: "msch.publish-workspace.touched-by",
  owns: ["src/publish-workspace/compat-plan.ts#touchedBy"],
  law: {
    statement:
      "touchedBy returns workspaces owning changed files plus their transitive dependents, all workspaces when root config or lockfile changes, and none for unrelated root docs.",
    authority: AUTHORITY,
    limits: "Evaluated on an enumerated three-workspace dependency graph.",
  },
  histories: {
    enumerated: CASES,
  },
  model: (plan) => plan.expected,
  driver: (plan, observe) => {
    observe("touched", touchedBy(REACHES, plan.changed));
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "touched",
      law: "touchedBy computes impacted workspaces",
      expected,
    }),
});
