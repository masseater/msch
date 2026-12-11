import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Option, String as Str, pipe } from "effect";
import { constantFrom, integer, record } from "fast-check";

import { CRASH, LOAD_FAILURE } from "./compat-start.ts";

/** @hime5 msch.test.compat-crash.runs */
const RUNS = 100;

/** @hime5 msch.test.compat-crash.one */
const ONE = 1;

/** @hime5 msch.test.compat-crash.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 msch.test.compat-crash.max-position */
const MAX_POSITION = 99;

/** @hime5 msch.test.compat-crash.slash */
const SLASH = "/";

/** @hime5 msch.test.compat-crash.authority */
const AUTHORITY = "libs/msch/AGENTS.md";

/** @hime5 msch.test.compat-crash.crash-stderr-kind */
type CrashStderrKind = "stack" | "module-error" | "syntax-error" | "usage";

/** @hime5 msch.test.compat-crash.load-stderr-kind */
type LoadStderrKind = "module-error" | "syntax-error" | "outside-runner" | "usage";

/** @hime5 msch.test.compat-crash.parsed-literal */
interface ParsedLiteral {
  readonly source: string;
  readonly flags: string;
}

/** @hime5 msch.test.compat-crash.literal-result */
interface LiteralResult {
  readonly isLiteral: boolean;
  readonly matched: boolean;
}

/** @hime5 msch.test.compat-crash.field-check */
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

const isAsciiLower = (value: string): boolean => {
  for (const char of value) {
    if (char < "a" || char > "z") {
      return false;
    }
  }
  return true;
};

const parseRegexLiteral = (literal: string): Option.Option<ParsedLiteral> => {
  if (!Str.startsWith(SLASH)(literal)) {
    return Option.none();
  }
  return pipe(
    literal,
    Str.lastIndexOf(SLASH),
    Option.filter((lastSlash) => lastSlash > ONE),
    Option.flatMap((lastSlash) => {
      const source = Str.slice(ONE, lastSlash)(literal);
      const flags = Str.slice(lastSlash + ONE)(literal);
      if (Str.isEmpty(source) || !isAsciiLower(flags)) {
        return Option.none();
      }
      return Option.some({ source, flags });
    }),
  );
};

const testLiteral = (literal: string, stderr: string): LiteralResult =>
  pipe(
    parseRegexLiteral(literal),
    Option.match({
      onNone: (): LiteralResult => ({ isLiteral: false, matched: false }),
      onSome: ({ source, flags }): LiteralResult => ({
        isLiteral: true,
        matched: new RegExp(source, flags).test(stderr),
      }),
    }),
  );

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
  line: integer({ min: ONE, max: MAX_POSITION }),
  column: integer({ min: ONE, max: MAX_POSITION }),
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
  owns: ["src/publish-workspace/compat-start.ts#CRASH"],
  law: {
    statement:
      "CRASH is a single regex literal string that matches module-load errors, syntax errors, and stack traces while allowing one-line usage messages.",
    authority: AUTHORITY,
    limits:
      "Evaluated on generated stderr outputs covering stack traces, module errors, syntax errors, and usage lines.",
  },
  histories: {
    arbitrary: crashPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    isLiteral: true,
    matched: plan.kind !== "usage",
  }),
  driver: (plan, observe) => {
    const result = testLiteral(CRASH, formatCrashStderr(plan));
    observe("isLiteral", result.isLiteral);
    observe("matched", result.matched);
  },
  check: (_plan, observations, expected) =>
    combineVerdicts([
      checkField({
        observations,
        checkpoint: "isLiteral",
        law: "CRASH is a regex literal",
        expected: expected.isLiteral,
      }),
      checkField({
        observations,
        checkpoint: "matched",
        law: "CRASH matches crash stderr",
        expected: expected.matched,
      }),
    ]),
});

oracleProperty({
  id: "msch.publish-workspace.compat-load-failure-pattern",
  owns: ["src/publish-workspace/compat-start.ts#LOAD_FAILURE"],
  law: {
    statement:
      "LOAD_FAILURE is a single regex literal string that matches module-load and syntax errors while ignoring stack traces from test-runner-only entries and usage text.",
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
    isLiteral: true,
    matched: plan.kind === "module-error" || plan.kind === "syntax-error",
  }),
  driver: (plan, observe) => {
    const result = testLiteral(LOAD_FAILURE, formatLoadStderr(plan));
    observe("isLiteral", result.isLiteral);
    observe("matched", result.matched);
  },
  check: (_plan, observations, expected) =>
    combineVerdicts([
      checkField({
        observations,
        checkpoint: "isLiteral",
        law: "LOAD_FAILURE is a regex literal",
        expected: expected.isLiteral,
      }),
      checkField({
        observations,
        checkpoint: "matched",
        law: "LOAD_FAILURE matches load failures only",
        expected: expected.matched,
      }),
    ]),
});
