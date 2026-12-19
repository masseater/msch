import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option, Order, Record as Rec, pipe } from "effect";
import { array, boolean, constant, integer, record, subarray, tuple } from "fast-check";
import type { Arbitrary } from "fast-check";

import { partition, shardTasks } from "./verify-plan.ts";
import type { Durations, Plan, PlannedTask } from "./verify-plan.ts";

/** @hime5 msch.test.verify-plan.zero */
const ZERO = 0;

/** @hime5 msch.test.verify-plan.one */
const ONE = 1;

/** @hime5 msch.test.verify-plan.runs */
const RUNS = 100;

/** @hime5 msch.test.verify-plan.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 msch.test.verify-plan.authority */
const AUTHORITY =
  "the load scheduler of the shared verify action before it moved into msch, extended with the memory condition decided on 2026-12-19";

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

/** @hime5 msch.test.verify-plan.even */
const EVEN = 2;

/** @hime5 msch.test.verify-plan.max-tasks */
const MAX_TASKS = 10;

/** @hime5 msch.test.verify-plan.max-shards */
const MAX_SHARDS = 8;

/** @hime5 msch.test.verify-plan.max-duration */
const MAX_DURATION = 5000;

/** @hime5 msch.test.verify-plan.sliced-task */
const SLICED_TASK = "test";

/** @hime5 msch.test.verify-plan.verify-task */
const VERIFY_TASK = "verify";

/** @hime5 msch.test.verify-plan.dag-case */
interface DagCase {
  readonly plan: Plan;
  readonly durations: Durations;
  readonly count: number;
}

const taskName = (index: number): string => {
  if (index === ONE) {
    return SLICED_TASK;
  }
  if (index % EVEN === ZERO) {
    return `libs/pkg-${String(index)}#check`;
  }
  return `root-task-${String(index)}`;
};

const buildDurations = (recorded: readonly string[], values: readonly number[]): Durations =>
  pipe(
    recorded,
    Arr.flatMap((name, index): readonly (readonly [string, number])[] =>
      pipe(
        Arr.get(values, index),
        Option.match({
          onNone: () => [],
          onSome: (value) => [[name, value]],
        }),
      ),
    ),
    Rec.fromEntries,
  );

/** @hime5 msch.test.verify-plan.dag-arb */
const dagArb: Arbitrary<DagCase> = record({
  taskCount: integer({ min: ZERO, max: MAX_TASKS }),
  count: integer({ min: ONE, max: MAX_SHARDS }),
}).chain(({ taskCount, count }) => {
  const names = pipe(Arr.makeBy(MAX_TASKS, taskName), Arr.take(taskCount));
  const nodeSpecs = pipe(
    names,
    Arr.map((name, index) =>
      record({
        name: constant(name),
        runs: boolean(),
        durationMs: integer({ min: ZERO, max: MAX_DURATION }),
        dependsOn: subarray(Arr.drop(names, index + ONE)),
      }),
    ),
  );
  return record({
    nodes: tuple(...nodeSpecs),
    verifyDeps: subarray(names),
    recordedDurations: subarray(names),
    durationValues: array(integer({ min: ONE, max: MAX_DURATION }), {
      minLength: taskCount,
      maxLength: taskCount,
    }),
  }).map(({ nodes, verifyDeps, recordedDurations, durationValues }) => {
    const entries = pipe(
      nodes,
      Arr.map((node): readonly [string, PlannedTask] => [
        node.name,
        { dependsOn: node.dependsOn, durationMs: node.durationMs, runs: node.runs },
      ]),
    );
    return {
      plan: Rec.fromEntries([
        [VERIFY_TASK, { dependsOn: verifyDeps, durationMs: ZERO, runs: false }],
        ...entries,
      ]),
      durations: buildDurations(recordedDurations, durationValues),
      count,
    };
  });
});

const unvisitedDeps = (
  plan: Plan,
  current: string,
  visited: ReadonlySet<string>,
): readonly string[] =>
  pipe(
    Rec.get(plan, current),
    Option.map((task) =>
      pipe(
        task.dependsOn,
        Arr.filter((dep) => !visited.has(dep)),
      ),
    ),
    Option.getOrElse((): readonly string[] => []),
  );

const reachableFrom = (plan: Plan, starts: readonly string[]): ReadonlySet<string> => {
  const visited = new Set<string>();
  const queue = [...starts];
  for (const current of queue) {
    if (!visited.has(current)) {
      visited.add(current);
      queue.push(...unvisitedDeps(plan, current, visited));
    }
  }
  return visited;
};

const collectExecutable = (
  plan: Plan,
  id: string,
  seenNonRunning: ReadonlySet<string>,
): readonly string[] =>
  Option.match(Rec.get(plan, id), {
    onNone: () => [id],
    onSome: (task) => {
      if (task.runs) {
        return [id];
      }
      if (seenNonRunning.has(id)) {
        return [];
      }
      const nextSeen = new Set([...seenNonRunning, id]);
      return pipe(
        task.dependsOn,
        Arr.flatMap((dep) => collectExecutable(plan, dep, nextSeen)),
      );
    },
  });

const specExecutableRoots = (plan: Plan, verifyTask: string): readonly string[] =>
  Option.match(Rec.get(plan, verifyTask), {
    onNone: () => [],
    onSome: (rootTask) =>
      pipe(
        rootTask.dependsOn,
        Arr.flatMap((dep) => collectExecutable(plan, dep, new Set<string>())),
        Arr.dedupe,
        Arr.sortBy(Order.String),
      ),
  });

const runsOrUnknown = (plan: Plan, id: string): boolean =>
  Option.match(Rec.get(plan, id), { onNone: () => true, onSome: (task) => task.runs });

const coveredByShards = (plan: Plan, shards: readonly (readonly string[])[]): readonly string[] => {
  const covered = new Set<string>();
  for (const [index, roots] of shards.entries()) {
    for (const { id } of shardTasks({
      plan,
      verifyTask: VERIFY_TASK,
      roots,
      slice: Option.some({ index, count: shards.length }),
    })) {
      covered.add(id);
    }
  }
  return pipe([...covered], Arr.sortBy(Order.String));
};

oracleProperty({
  id: "verify.partition-and-shard-tasks-coverage",
  owns: [
    "src/verify-workspace/verify-plan.ts#partition",
    "src/verify-workspace/verify-plan.ts#shardTasks",
  ],
  law: {
    statement:
      "For any acyclic task DAG, duration map, and shard count >= 1, partition assigns every executable root except the sliced test task to exactly one shard, every shard runs its slice of the test task, and the tasks each shard schedules, its roots, their dependencies and its slice of the test task, cover 100% of reachable tasks that run with zero omissions.",
    authority: AUTHORITY,
    limits: "Assumes an acyclic task dependency graph (DAG) with finite non-negative durations.",
  },
  histories: {
    arbitrary: dagArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    const executable = specExecutableRoots(plan.plan, VERIFY_TASK);
    const roots = pipe(
      executable,
      Arr.filter((root) => root !== SLICED_TASK),
    );
    const covered = pipe(
      [...reachableFrom(plan.plan, executable)],
      Arr.filter((id) => runsOrUnknown(plan.plan, id)),
      Arr.sortBy(Order.String),
    );
    return {
      shardCount: plan.count,
      totalAssignedCount: roots.length,
      assignedRootsSorted: roots,
      covered,
    };
  },
  driver: (plan, observe) => {
    const shards = partition({
      plan: plan.plan,
      durations: plan.durations,
      count: plan.count,
      verifyTask: VERIFY_TASK,
    });
    const flatRoots = Arr.flatten(shards);
    observe("shardCount", shards.length);
    observe("totalAssignedCount", flatRoots.length);
    observe("assignedRootsSorted", pipe(Arr.dedupe(flatRoots), Arr.sortBy(Order.String)));
    observe("covered", coveredByShards(plan.plan, shards));
  },
  check: (_plan, observations, expected): Verdict =>
    differs(
      "shardCount",
      "exact shard count",
      observedAt(observations, "shardCount"),
      expected.shardCount,
    ) ??
    differs(
      "totalAssignedCount",
      "no duplicate root assignments across shards",
      observedAt(observations, "totalAssignedCount"),
      expected.totalAssignedCount,
    ) ??
    differs(
      "assignedRootsSorted",
      "100% of executable roots assigned with zero omissions",
      observedAt(observations, "assignedRootsSorted"),
      expected.assignedRootsSorted,
    ) ??
    differs(
      "covered",
      "the shards schedule 100% of reachable tasks that run",
      observedAt(observations, "covered"),
      expected.covered,
    ) ??
    pass,
});

/** @hime5 msch.test.verify-plan.once-authority */
const ONCE_AUTHORITY =
  "the owner's 2026-12-19 request that the remote cache work, after shards that ran the same tasks used up the daily upload and read caps of task-cache";

const scheduledIds = (plan: Plan, shards: readonly (readonly string[])[]): readonly string[] =>
  pipe(
    shards,
    Arr.flatMap((roots, index) =>
      shardTasks({
        plan,
        verifyTask: VERIFY_TASK,
        roots,
        slice: Option.some({ index, count: shards.length }),
      }),
    ),
    Arr.map(({ id }) => id),
  );

const onSeveralShards = (ids: readonly string[]): readonly string[] =>
  pipe(
    Arr.groupBy(ids, (id) => id),
    Rec.filter((runs) => runs.length > ONE),
    Rec.keys,
    Arr.sortBy(Order.String),
  );

const everyShardRuns = (dag: DagCase): readonly string[] => {
  const executable = specExecutableRoots(dag.plan, VERIFY_TASK);
  if (dag.count <= ONE || !Arr.contains(executable, SLICED_TASK)) {
    return [];
  }
  return pipe(
    [...reachableFrom(dag.plan, [SLICED_TASK])],
    Arr.filter((id) => runsOrUnknown(dag.plan, id)),
    Arr.sortBy(Order.String),
  );
};

oracleProperty({
  id: "verify.partition-runs-each-task-once",
  owns: ["src/verify-workspace/verify-plan.ts#partition"],
  law: {
    statement:
      "For any acyclic task DAG, duration map, and shard count >= 1, a task is scheduled on more than one shard only when every shard runs it for its slice of the test task, so each task outside the test task's dependencies runs on exactly one shard.",
    authority: ONCE_AUTHORITY,
    limits: "Assumes an acyclic task dependency graph (DAG) with finite non-negative durations.",
  },
  histories: {
    arbitrary: dagArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (dag) => ({ onSeveral: everyShardRuns(dag) }),
  driver: (dag, observe) => {
    const shards = partition({
      plan: dag.plan,
      durations: dag.durations,
      count: dag.count,
      verifyTask: VERIFY_TASK,
    });
    observe("onSeveral", onSeveralShards(scheduledIds(dag.plan, shards)));
  },
  check: (_dag, observations, expected): Verdict =>
    differs(
      "onSeveral",
      "only the tasks every shard runs for its slice of the test task appear on several shards",
      observedAt(observations, "onSeveral"),
      expected.onSeveral,
    ) ?? pass,
});
