import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Effect, Number as Num, Schema, pipe } from "effect";
import { boolean, record } from "fast-check";

import { CircularDependencies, wavesOf } from "./order.ts";

/** @hime5 msch.test.order.runs */
const RUNS = 100;

/** @hime5 msch.test.order.root-depth */
const ROOT_DEPTH = 0;

/** @hime5 msch.test.order.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.order.behind-root */
const BEHIND_ROOT = 1;

/** @hime5 msch.test.order.step */
const STEP = 1;

/** @hime5 msch.test.order.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.order.authority */
const AUTHORITY = "libs/msch/AGENTS.md";

/** @hime5 msch.test.order.nodes */
const NODES = ["libs/a", "libs/b", "libs/c", "libs/d"] as const;

type NodeDirectory = (typeof NODES)[number];

/** @hime5 msch.test.order.step-spec */
interface StepSpec {
  readonly directory: string;
  readonly needs: readonly string[];
}

/** @hime5 msch.test.order.dag-plan */
interface DagPlan {
  readonly aNeedsB: boolean;
  readonly aNeedsC: boolean;
  readonly bNeedsC: boolean;
  readonly aNeedsExternal: boolean;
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

const maxOf = (values: readonly number[]): number => {
  if (Arr.isReadonlyArrayNonEmpty(values)) {
    return Arr.max(values, Num.Order);
  }
  return ROOT_DEPTH;
};

/** @hime5 msch.test.order.dag-plan-arb */
const dagPlanArb = record({
  aNeedsB: boolean(),
  aNeedsC: boolean(),
  bNeedsC: boolean(),
  aNeedsExternal: boolean(),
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

const depthOfB = (plan: DagPlan): number => {
  if (plan.bNeedsC) {
    return BEHIND_ROOT;
  }
  return ROOT_DEPTH;
};

const depthOfA = (plan: DagPlan): number => {
  const depths: number[] = [];
  if (plan.aNeedsB) {
    depths.push(depthOfB(plan) + STEP);
  }
  if (plan.aNeedsC) {
    depths.push(BEHIND_ROOT);
  }
  return maxOf(depths);
};

const depthOf = (plan: DagPlan, directory: NodeDirectory): number => {
  if (directory === "libs/b") {
    return depthOfB(plan);
  }
  if (directory === "libs/a") {
    return depthOfA(plan);
  }
  return ROOT_DEPTH;
};

const expectedWaves = (plan: DagPlan): readonly (readonly string[])[] => {
  const maxDepth = maxOf(
    pipe(
      NODES,
      Arr.map((node) => depthOf(plan, node)),
    ),
  );
  const waves: (readonly string[])[] = [];
  for (let level = ROOT_DEPTH; level <= maxDepth; level += STEP) {
    waves.push(
      pipe(
        NODES,
        Arr.filter((node) => depthOf(plan, node) === level),
      ),
    );
  }
  return waves;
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
  id: "msch.publish-workspace.waves-of-dag",
  owns: ["src/publish-workspace/dispatch-publish/order.ts#wavesOf"],
  law: {
    statement:
      "wavesOf ignores non-due dependencies and groups workspaces into topological dependency waves where every workspace appears in the earliest wave strictly after all its due dependencies.",
    authority: AUTHORITY,
    limits: "Evaluated on generated 4-node DAGs with optional external needs.",
  },
  histories: {
    arbitrary: dagPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    waves: expectedWaves(plan),
  }),
  driver: (plan, observe) =>
    wavesOf(buildDagSteps(plan)).pipe(
      Effect.andThen((waves) =>
        Effect.sync(() => {
          observe(
            "waves",
            pipe(
              waves,
              Arr.map((wave) => Arr.fromIterable(wave)),
            ),
          );
        }),
      ),
      Effect.runPromise,
    ),
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "waves",
      law: "wavesOf topological dependency layers",
      expected: expected.waves,
    }),
});

oracleProperty({
  id: "msch.publish-workspace.waves-of-cycle",
  owns: ["src/publish-workspace/dispatch-publish/order.ts#wavesOf"],
  law: {
    statement:
      "wavesOf fails with CircularDependencies when due workspaces form a dependency cycle.",
    authority: AUTHORITY,
    limits: "Evaluated on 2-node cycles with optional independent sibling workspaces.",
  },
  histories: {
    arbitrary: cyclePlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: () => ({ circular: true }),
  driver: (plan, observe) =>
    wavesOf(cycleSteps(plan)).pipe(
      Effect.as(false),
      Effect.catchIf(Schema.is(CircularDependencies), () => Effect.succeed(true)),
      Effect.catchCause(() => Effect.succeed(false)),
      Effect.andThen((circular) =>
        Effect.sync(() => {
          observe("circular", circular);
        }),
      ),
      Effect.runPromise,
    ),
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "circular",
      law: "wavesOf rejects dependency cycles with CircularDependencies",
      expected: expected.circular,
    }),
});
