import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Effect, Exit, Ref, pipe } from "effect";
import { boolean, record } from "fast-check";

import { inDependencyOrder } from "./order.ts";
import type { Outcome } from "./order.ts";

/** @hime5 msch.test.order.runs */
const RUNS = 100;

/** @hime5 msch.test.order.zero */
const ZERO = 0;

/** @hime5 msch.test.order.one */
const ONE = 1;

/** @hime5 msch.test.order.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 msch.test.order.authority */
const AUTHORITY = "libs/msch/AGENTS.md";

/** @hime5 msch.test.order.step-spec */
interface StepSpec {
  readonly directory: string;
  readonly needs: readonly string[];
}

/** @hime5 msch.test.order.outcome-entry */
interface OutcomeEntry {
  readonly directory: string;
  readonly outcome: Outcome;
}

/** @hime5 msch.test.order.dag-plan */
interface DagPlan {
  readonly aNeedsB: boolean;
  readonly aNeedsC: boolean;
  readonly bNeedsC: boolean;
  readonly aNeedsExternal: boolean;
  readonly failA: boolean;
  readonly failB: boolean;
  readonly failC: boolean;
  readonly failD: boolean;
}

/** @hime5 msch.test.order.cycle-plan */
interface CyclePlan {
  readonly includeIndependent: boolean;
  readonly independentNeedsCycle: boolean;
}

/** @hime5 msch.test.order.field-check */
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

/** @hime5 msch.test.order.dag-plan-arb */
const dagPlanArb = record({
  aNeedsB: boolean(),
  aNeedsC: boolean(),
  bNeedsC: boolean(),
  aNeedsExternal: boolean(),
  failA: boolean(),
  failB: boolean(),
  failC: boolean(),
  failD: boolean(),
});

/** @hime5 msch.test.order.cycle-plan-arb */
const cyclePlanArb = record({
  includeIndependent: boolean(),
  independentNeedsCycle: boolean(),
});

const needsForA = (plan: DagPlan): readonly string[] => {
  const needs: string[] = [];
  if (plan.aNeedsB) {
    needs.push("libs/b");
  }
  if (plan.aNeedsC) {
    needs.push("libs/c");
  }
  if (plan.aNeedsExternal) {
    needs.push("libs/external");
  }
  return needs;
};

const buildDagSteps = (plan: DagPlan): readonly StepSpec[] => {
  const bNeeds: string[] = [];
  if (plan.bNeedsC) {
    bNeeds.push("libs/c");
  }
  return [
    { directory: "libs/a", needs: needsForA(plan) },
    { directory: "libs/b", needs: bNeeds },
    { directory: "libs/c", needs: [] },
    { directory: "libs/d", needs: [] },
  ];
};

const failingSet = (plan: DagPlan): readonly string[] => {
  const failing: string[] = [];
  if (plan.failA) {
    failing.push("libs/a");
  }
  if (plan.failB) {
    failing.push("libs/b");
  }
  if (plan.failC) {
    failing.push("libs/c");
  }
  if (plan.failD) {
    failing.push("libs/d");
  }
  return failing;
};

const outcomeFor = (skipped: boolean, failed: boolean): Outcome => {
  if (skipped) {
    return "skipped";
  }
  if (failed) {
    return "failed";
  }
  return "succeeded";
};

const expectedOutcomes = (plan: DagPlan): readonly OutcomeEntry[] => {
  const cOutcome = outcomeFor(false, plan.failC);
  const bSkipped = plan.bNeedsC && cOutcome !== "succeeded";
  const bOutcome = outcomeFor(bSkipped, plan.failB);
  const aSkipped =
    (plan.aNeedsB && bOutcome !== "succeeded") || (plan.aNeedsC && cOutcome !== "succeeded");
  const aOutcome = outcomeFor(aSkipped, plan.failA);
  const dOutcome = outcomeFor(false, plan.failD);
  return [
    { directory: "libs/a", outcome: aOutcome },
    { directory: "libs/b", outcome: bOutcome },
    { directory: "libs/c", outcome: cOutcome },
    { directory: "libs/d", outcome: dOutcome },
  ];
};

const ranBefore = (started: readonly string[], dep: string, dependent: string): boolean => {
  const depIdx = started.indexOf(dep);
  const dependentIdx = started.indexOf(dependent);
  if (dependentIdx < ZERO) {
    return true;
  }
  return depIdx >= ZERO && depIdx < dependentIdx;
};

const checkDependencyOrder = (plan: DagPlan, started: readonly string[]): boolean => {
  if (plan.bNeedsC && !ranBefore(started, "libs/c", "libs/b")) {
    return false;
  }
  if (plan.aNeedsB && !ranBefore(started, "libs/b", "libs/a")) {
    return false;
  }
  if (plan.aNeedsC && !ranBefore(started, "libs/c", "libs/a")) {
    return false;
  }
  return true;
};

const cycleSteps = (plan: CyclePlan): readonly StepSpec[] => {
  const steps: StepSpec[] = [
    { directory: "libs/a", needs: ["libs/b"] },
    { directory: "libs/b", needs: ["libs/a"] },
  ];
  if (plan.includeIndependent) {
    const needs: string[] = [];
    if (plan.independentNeedsCycle) {
      needs.push("libs/a");
    }
    steps.push({ directory: "libs/c", needs });
  }
  return steps;
};

oracleProperty({
  id: "msch.publish-workspace.in-dependency-order-dag",
  owns: ["src/publish-workspace/order.ts#inDependencyOrder"],
  law: {
    statement:
      "inDependencyOrder ignores non-due dependencies, runs every due dependency before dependents, skips dependents of failed or skipped steps without starting them, and returns outcomes in input order.",
    authority: AUTHORITY,
    limits:
      "Evaluated on generated 4-node DAGs with optional external needs and arbitrary node failures.",
  },
  histories: {
    arbitrary: dagPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    finished: expectedOutcomes(plan),
    orderRespected: true,
    skippedNeverStarted: true,
  }),
  driver: (plan, observe) => {
    const failing = failingSet(plan);
    const program = Effect.gen(function* runDag() {
      const started = yield* Ref.make<readonly string[]>([]);
      const run = (directory: string): Effect.Effect<boolean> =>
        Ref.update(started, Arr.append(directory)).pipe(
          Effect.as(!Arr.contains(failing, directory)),
        );
      const finished = yield* inDependencyOrder(buildDagSteps(plan), run);
      const ran = yield* Ref.get(started);
      const skippedDirs = pipe(
        finished,
        Arr.flatMap((entry) => {
          if (entry.outcome === "skipped") {
            return [entry.directory];
          }
          return [];
        }),
      );
      observe(
        "finished",
        pipe(
          finished,
          Arr.map((entry) => ({ directory: entry.directory, outcome: entry.outcome })),
        ),
      );
      observe("orderRespected", checkDependencyOrder(plan, ran));
      observe(
        "skippedNeverStarted",
        !pipe(
          skippedDirs,
          Arr.some((dir) => Arr.contains(ran, dir)),
        ),
      );
    });
    return Effect.runPromise(program);
  },
  check: (_plan, observations, expected) =>
    combineVerdicts([
      checkField({
        observations,
        checkpoint: "finished",
        law: "inDependencyOrder outcomes",
        expected: expected.finished,
      }),
      checkField({
        observations,
        checkpoint: "orderRespected",
        law: "dependencies start before dependents",
        expected: expected.orderRespected,
      }),
      checkField({
        observations,
        checkpoint: "skippedNeverStarted",
        law: "skipped steps never start",
        expected: expected.skippedNeverStarted,
      }),
    ]),
});

oracleProperty({
  id: "msch.publish-workspace.in-dependency-order-cycle",
  owns: ["src/publish-workspace/order.ts#inDependencyOrder"],
  law: {
    statement:
      "inDependencyOrder fails before running any workspace when due workspaces form a dependency cycle.",
    authority: AUTHORITY,
    limits: "Evaluated on 2-node cycles with optional independent sibling workspaces.",
  },
  histories: {
    arbitrary: cyclePlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => ({ failed: true, started: [] }),
  driver: (plan, observe) => {
    const program = Effect.gen(function* runCycle() {
      const started = yield* Ref.make<readonly string[]>([]);
      const run = (directory: string): Effect.Effect<boolean> =>
        Ref.update(started, Arr.append(directory)).pipe(Effect.as(true));
      const exit = yield* inDependencyOrder(cycleSteps(plan), run).pipe(Effect.exit);
      const ran = yield* Ref.get(started);
      observe("failed", Exit.isFailure(exit));
      observe("started", [...ran]);
    });
    return Effect.runPromise(program);
  },
  check: (_plan, observations, expected) =>
    combineVerdicts([
      checkField({
        observations,
        checkpoint: "failed",
        law: "inDependencyOrder rejects cycles",
        expected: expected.failed,
      }),
      checkField({
        observations,
        checkpoint: "started",
        law: "no workspace starts on cycle",
        expected: expected.started,
      }),
    ]),
});
