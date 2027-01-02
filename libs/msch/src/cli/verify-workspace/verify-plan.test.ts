import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option, Order, Record as Rec, String as Str, pipe } from "effect";
import { array, boolean, constant, integer, record, subarray, tuple } from "fast-check";
import type { Arbitrary } from "fast-check";

import type { NumberRecord } from "./verify-json.ts";
import { boardOf, partition, shardTasks } from "./verify-plan.ts";
import type { Plan, PlannedTask, Slice } from "./verify-plan.ts";

/** @hime5 msch.test.verify-plan.divisible */
const DIVISIBLE = 0;

/** @hime5 msch.test.verify-plan.lowest */
const LOWEST = 0;

/** @hime5 msch.test.verify-plan.no-time */
const NO_TIME = 0;

/** @hime5 msch.test.verify-plan.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.verify-plan.at-least */
const AT_LEAST = 1;

/** @hime5 msch.test.verify-plan.step */
const STEP = 1;

/** @hime5 msch.test.verify-plan.alone */
const ALONE = 1;

/** @hime5 msch.test.verify-plan.unsharded */
const UNSHARDED = 1;

/** @hime5 msch.test.verify-plan.unknown-weight */
const UNKNOWN_WEIGHT = 1;

/** @hime5 msch.test.verify-plan.count-start */
const COUNT_START = 1;

/** @hime5 msch.test.verify-plan.shortest */
const SHORTEST = 1;

/** @hime5 msch.test.verify-plan.runs */
const RUNS = 100;

/** @hime5 msch.test.verify-plan.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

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

/** @hime5 msch.test.verify-plan.usage-task */
const USAGE_TASK = "usage";

/** @hime5 msch.test.verify-plan.verify-task */
const VERIFY_TASK = "verify";

/** @hime5 msch.test.verify-plan.names */
const NAMES: Readonly<Record<number, string>> = { 1: USAGE_TASK, 3: SLICED_TASK };

/** @hime5 msch.test.verify-plan.dag-case */
interface DagCase {
  readonly plan: Plan;
  readonly durations: NumberRecord;
  readonly count: number;
}

const unnamedTask = (index: number): string => {
  if (index % EVEN === DIVISIBLE) {
    return `libs/pkg-${String(index)}#check`;
  }
  return `root-task-${String(index)}`;
};

const taskName = (index: number): string => NAMES[index] ?? unnamedTask(index);

const buildDurations = (recorded: readonly string[], values: readonly number[]): NumberRecord =>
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
  taskCount: integer({ min: LOWEST, max: MAX_TASKS }),
  count: integer({ min: AT_LEAST, max: MAX_SHARDS }),
}).chain(({ taskCount, count }) => {
  const names = pipe(Arr.makeBy(MAX_TASKS, taskName), Arr.take(taskCount));
  const nodeSpecs = pipe(
    names,
    Arr.map((name, index) =>
      record({
        name: constant(name),
        runs: boolean(),
        durationMs: integer({ min: LOWEST, max: MAX_DURATION }),
        dependsOn: subarray(Arr.drop(names, index + STEP)),
      }),
    ),
  );
  return record({
    nodes: tuple(...nodeSpecs),
    verifyDeps: subarray(names),
    recordedDurations: subarray(names),
    durationValues: array(integer({ min: AT_LEAST, max: MAX_DURATION }), {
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
        [VERIFY_TASK, { dependsOn: verifyDeps, durationMs: NO_TIME, runs: false }],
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

const meteredTasks = (plan: Plan): readonly string[] => {
  if (Arr.contains(specExecutableRoots(plan, VERIFY_TASK), USAGE_TASK)) {
    return specExecutableRoots(plan, USAGE_TASK);
  }
  return [];
};

const onEveryShard = (plan: Plan): readonly string[] =>
  pipe(
    specExecutableRoots(plan, VERIFY_TASK),
    Arr.filter((root) => root === SLICED_TASK || root === USAGE_TASK),
  );

const onOneShard = (plan: Plan): readonly string[] =>
  pipe(
    [...specExecutableRoots(plan, VERIFY_TASK), ...meteredTasks(plan)],
    Arr.difference(onEveryShard(plan)),
    Arr.dedupe,
    Arr.sortBy(Order.String),
  );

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
    "src/cli/verify-workspace/verify-plan.ts#partition",
    "src/cli/verify-workspace/verify-plan.ts#shardTasks",
  ],
  law: {
    statement:
      "For any acyclic task DAG, duration map, and shard count >= 1, partition assigns every executable root except the sliced test task and the usage task, and every task that the usage task waits for, to exactly one shard, every shard runs its slice of the test task and the usage task, and the tasks each shard schedules, its roots, their dependencies, its slice of the test task and the usage task, cover 100% of reachable tasks that run with zero omissions.",
    authority: AUTHORITY,
    limits: "Assumes an acyclic task dependency graph (DAG) with finite non-negative durations.",
  },
  histories: {
    arbitrary: dagArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    const roots = onOneShard(plan.plan);
    const covered = pipe(
      [...reachableFrom(plan.plan, specExecutableRoots(plan.plan, VERIFY_TASK))],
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
    Rec.filter((runs) => runs.length > ALONE),
    Rec.keys,
    Arr.sortBy(Order.String),
  );

const everyShardRuns = (dag: DagCase): readonly string[] => {
  if (dag.count <= UNSHARDED) {
    return [];
  }
  const repeated = onEveryShard(dag.plan);
  const testing = reachableFrom(dag.plan, Arr.intersection(repeated, [SLICED_TASK]));
  return pipe(
    [...testing, ...repeated],
    Arr.filter((id) => runsOrUnknown(dag.plan, id)),
    Arr.dedupe,
    Arr.sortBy(Order.String),
  );
};

oracleProperty({
  id: "verify.partition-runs-each-task-once",
  owns: ["src/cli/verify-workspace/verify-plan.ts#partition"],
  law: {
    statement:
      "For any acyclic task DAG, duration map, and shard count >= 1, a task is scheduled on more than one shard only when every shard runs it for its slice of the test task or it is the usage task, so each other task outside the test task's dependencies runs on exactly one shard.",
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
      "only the usage task and the tasks every shard runs for its slice of the test task appear on several shards",
      observedAt(observations, "onSeveral"),
      expected.onSeveral,
    ) ?? pass,
});

/** @hime5 msch.test.verify-plan.usage-authority */
const USAGE_AUTHORITY =
  "the checks count the calls of metered libraries in a file on the machine that runs them, and the usage task sends that file";

/** @hime5 msch.test.verify-plan.usage-on-shard */
interface UsageOnShard {
  readonly sends: boolean;
  readonly unawaited: readonly string[];
}

const usageOnShard = (plan: Plan, roots: readonly string[], slice: Slice): UsageOnShard => {
  const tasks = shardTasks({ plan, verifyTask: VERIFY_TASK, roots, slice: Option.some(slice) });
  const { dependsOn } = boardOf(plan, tasks, () => UNKNOWN_WEIGHT);
  const awaited = dependsOn.get(USAGE_TASK) ?? [];
  const unawaited = pipe(
    tasks,
    Arr.map(({ id }) => id),
    Arr.intersection(meteredTasks(plan)),
    Arr.difference(awaited),
  );
  return { sends: dependsOn.has(USAGE_TASK), unawaited };
};

oracleProperty({
  id: "verify.every-shard-sends-its-usage",
  owns: [
    "src/cli/verify-workspace/verify-plan.ts#partition",
    "src/cli/verify-workspace/verify-plan.ts#shardTasks",
    "src/cli/verify-workspace/verify-plan.ts#boardOf",
  ],
  law: {
    statement:
      "For any acyclic task DAG whose verify task names the usage task, every shard runs the usage task, and on each shard it waits for every task it depends on that the shard runs.",
    authority: USAGE_AUTHORITY,
    limits: "Assumes an acyclic task dependency graph (DAG) with finite non-negative durations.",
  },
  histories: {
    arbitrary: dagArb.filter(({ plan }) => Arr.contains(onEveryShard(plan), USAGE_TASK)),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: ({ count }) => ({ shards: Arr.makeBy(count, () => ({ sends: true, unawaited: [] })) }),
  driver: ({ plan, durations, count }, observe) => {
    const shards = partition({ plan, durations, count, verifyTask: VERIFY_TASK });
    observe(
      "shards",
      pipe(
        shards,
        Arr.map((roots, index) => usageOnShard(plan, roots, { index, count })),
      ),
    );
  },
  check: (_dag, observations, expected): Verdict =>
    differs(
      "shards",
      "each shard sends the counters its own checks wrote",
      observedAt(observations, "shards"),
      expected.shards,
    ) ?? pass,
});

/** @hime5 msch.test.verify-plan.slice-option */
const SLICE_OPTION = "--shard=";

/** @hime5 msch.test.verify-plan.whole-test */
const WHOLE_TEST = "every test";

/** @hime5 msch.test.verify-plan.coverage-task */
const COVERAGE_TASK = "coverage";

/** @hime5 msch.test.verify-plan.named-tasks */
const NAMED_TASKS: readonly (readonly string[])[] = [
  [],
  ["lint"],
  [SLICED_TASK],
  [COVERAGE_TASK],
  [COVERAGE_TASK, "lint"],
  [COVERAGE_TASK, SLICED_TASK],
  [COVERAGE_TASK, "lint", SLICED_TASK],
];

/** @hime5 msch.test.verify-plan.test-states */
const TEST_STATES = ["no test", "one shard runs every test", "each shard runs a slice"] as const;

/** @hime5 msch.test.verify-plan.testing-case */
interface TestingCase {
  readonly named: readonly string[];
  readonly coverageDependsOnTest: boolean;
  readonly testRuns: boolean;
  readonly count: number;
}

/** @hime5 msch.test.verify-plan.testing-cases */
const TESTING_CASES: readonly TestingCase[] = pipe(
  Arr.Do,
  Arr.bind("named", () => NAMED_TASKS),
  Arr.bind("coverageDependsOnTest", () => [true, false]),
  Arr.bind("testRuns", () => [true, false]),
  Arr.bind("count", () => Arr.range(COUNT_START, MAX_SHARDS)),
);

const testingPlan = ({ named, coverageDependsOnTest, testRuns }: TestingCase): Plan => {
  const task: PlannedTask = { dependsOn: [], durationMs: SHORTEST, runs: true };
  const tested = pipe(
    [SLICED_TASK],
    Arr.filter(() => coverageDependsOnTest),
  );
  return {
    lint: task,
    [SLICED_TASK]: { ...task, runs: testRuns },
    [COVERAGE_TASK]: { ...task, dependsOn: tested },
    [VERIFY_TASK]: { ...task, dependsOn: named, runs: false },
  };
};

const testPartOf = (args: readonly string[]): string =>
  pipe(
    Arr.last(args),
    Option.filter(Str.startsWith(SLICE_OPTION)),
    Option.match({ onNone: () => WHOLE_TEST, onSome: Str.slice(SLICE_OPTION.length) }),
  );

const scheduledTestParts = (testing: TestingCase): readonly string[] => {
  const plan = testingPlan(testing);
  const { count } = testing;
  return pipe(
    partition({ plan, durations: {}, count, verifyTask: VERIFY_TASK }),
    Arr.flatMap((roots, index) => {
      const slice = Option.some({ index, count });
      return shardTasks({ plan, verifyTask: VERIFY_TASK, roots, slice });
    }),
    Arr.filter(({ id }) => id === SLICED_TASK),
    Arr.map(({ args }) => testPartOf(args)),
  );
};

const stateOf = (testing: TestingCase): (typeof TEST_STATES)[number] => {
  const { named, coverageDependsOnTest, testRuns } = testing;
  if (testRuns && Arr.contains(named, SLICED_TASK)) {
    return "each shard runs a slice";
  }
  if (testRuns && coverageDependsOnTest && Arr.contains(named, COVERAGE_TASK)) {
    return "one shard runs every test";
  }
  return "no test";
};

const owedTestParts = (testing: TestingCase): readonly string[] => {
  const parts = {
    "no test": [],
    "one shard runs every test": [WHOLE_TEST],
    "each shard runs a slice": Arr.makeBy(
      testing.count,
      (index) => `${String(index + STEP)}/${String(testing.count)}`,
    ),
  };
  return parts[stateOf(testing)];
};

oracleProperty({
  id: "verify.shards-run-every-test",
  owns: [
    "src/cli/verify-workspace/verify-plan.ts#partition",
    "src/cli/verify-workspace/verify-plan.ts#shardTasks",
  ],
  law: {
    statement:
      "The shards together run every test: each shard its own slice when the verify task names the test task, and one shard the whole test task when only another task that verify names depends on it.",
    authority: AUTHORITY,
    limits:
      "Evaluated on every plan of a verify task, a lint task, a test task and a coverage task that may depend on the test task, for one to eight shards.",
  },
  histories: { enumerated: TESTING_CASES, states: TEST_STATES },
  model: (testing) => ({ testParts: owedTestParts(testing) }),
  driver: (testing, observe) => {
    observe("reach", stateOf(testing));
    observe("testParts", scheduledTestParts(testing));
  },
  check: (_testing, observations, expected): Verdict =>
    differs(
      "testParts",
      "the shards together run every test",
      observedAt(observations, "testParts"),
      expected.testParts,
    ) ?? pass,
});
