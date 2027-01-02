import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { constantFrom, integer, record } from "fast-check";

import { CRASH, LOAD_FAILURE } from "./compat-start.ts";

/** @hime5 msch.test.compat-crash.runs */
const RUNS = 100;

/** @hime5 msch.test.compat-crash.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.compat-crash.at-least */
const AT_LEAST = 1;

/** @hime5 msch.test.compat-crash.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.compat-crash.max-position */
const MAX_POSITION = 99;

/** @hime5 msch.test.compat-crash.authority */
const AUTHORITY = "libs/msch/AGENTS.md";

/** @hime5 msch.test.compat-crash.crash-stderr-kind */
type CrashStderrKind = "stack" | "module-error" | "syntax-error" | "usage";

/** @hime5 msch.test.compat-crash.load-stderr-kind */
type LoadStderrKind = "module-error" | "syntax-error" | "outside-runner" | "usage";

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const checkField = (
  observations: readonly Observation[],
  checkpoint: string,
  expected: unknown,
): Verdict =>
  differs(checkpoint, checkpoint, observedAt(observations, checkpoint), expected) ?? pass;

/** @hime5 msch.test.compat-crash.crash-plan */
interface CrashPlan {
  readonly kind: CrashStderrKind;
  readonly tool: string;
  readonly line: number;
  readonly column: number;
}

/** @hime5 msch.test.compat-crash.crash-plan-arb */
const crashPlanArb = record({
  kind: constantFrom<CrashStderrKind>("stack", "module-error", "syntax-error", "usage"),
  tool: constantFrom("tool", "msch", "y8", "pkg"),
  line: integer({ min: AT_LEAST, max: MAX_POSITION }),
  column: integer({ min: AT_LEAST, max: MAX_POSITION }),
});

const formatCrashStderr = ({ kind, tool, line, column }: CrashPlan): string => {
  if (kind === "stack") {
    return `UsageError: usage\n    at main (file:///bin/${tool}.js:${String(line)}:${String(column)})\n`;
  }
  if (kind === "module-error") {
    return `Error [ERR_MODULE_NOT_FOUND]: Cannot find package '${tool}'`;
  }
  if (kind === "syntax-error") {
    return `SyntaxError: Unexpected token in ${tool}`;
  }
  return `${tool}: usage: ${tool} <file>\n`;
};

/** @hime5 msch.test.compat-crash.load-plan */
interface LoadPlan {
  readonly kind: LoadStderrKind;
  readonly pkg: string;
}

/** @hime5 msch.test.compat-crash.load-plan-arb */
const loadPlanArb = record({
  kind: constantFrom<LoadStderrKind>("module-error", "syntax-error", "outside-runner", "usage"),
  pkg: constantFrom("x", "tool", "vitest-helper"),
});

const formatLoadStderr = ({ kind, pkg }: LoadPlan): string => {
  if (kind === "module-error") {
    return `Error [ERR_MODULE_NOT_FOUND]: Cannot find package '${pkg}'`;
  }
  if (kind === "syntax-error") {
    return `SyntaxError: Unexpected export in '${pkg}'`;
  }
  if (kind === "outside-runner") {
    return "Error: Vitest failed to access its internal state.\n    at getWorkerState (file:///node_modules/vitest/dist/utils.js:8:26)\n";
  }
  return `${pkg}: usage: ${pkg} <file>\n`;
};

oracleProperty({
  id: "msch.publish-workspace.compat-crash-pattern",
  owns: ["src/publish-workspace/check-compat/compat-start.ts#CRASH"],
  law: {
    statement:
      "CRASH matches module-load errors, syntax errors, and stack traces while allowing one-line usage messages.",
    authority: AUTHORITY,
    limits:
      "Evaluated on generated stderr outputs covering stack traces, module errors, syntax errors, and usage lines.",
  },
  histories: {
    arbitrary: crashPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({ matched: plan.kind !== "usage" }),
  driver: (plan, observe) => {
    observe("matched", CRASH.test(formatCrashStderr(plan)));
  },
  check: (_plan, observations, expected) => checkField(observations, "matched", expected.matched),
});

oracleProperty({
  id: "msch.publish-workspace.compat-load-failure-pattern",
  owns: ["src/publish-workspace/check-compat/compat-start.ts#LOAD_FAILURE"],
  law: {
    statement:
      "LOAD_FAILURE matches module-load and syntax errors while ignoring stack traces from test-runner-only entries and usage text.",
    authority: AUTHORITY,
    limits:
      "Evaluated on generated stderr outputs covering module errors, syntax errors, test-runner stack traces, and usage lines.",
  },
  histories: {
    arbitrary: loadPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    matched: plan.kind === "module-error" || plan.kind === "syntax-error",
  }),
  driver: (plan, observe) => {
    observe("matched", LOAD_FAILURE.test(formatLoadStderr(plan)));
  },
  check: (_plan, observations, expected) => checkField(observations, "matched", expected.matched),
});
