import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Number as Num, Option, Order, pipe } from "effect";
import {
  array,
  constant,
  constantFrom,
  integer,
  record,
  shuffledSubarray,
  subarray,
  tuple,
} from "fast-check";
import type { Arbitrary } from "fast-check";

import { admits, admittedIn, blocked, rankedBy, ready } from "./load-scheduler.ts";
import type { Board, Capacity, Load, TaskState } from "./load-scheduler.ts";

/** @hime5 msch.test.load-scheduler.nothing */
const NOTHING = 0;

/** @hime5 msch.test.load-scheduler.lowest */
const LOWEST = 0;

/** @hime5 msch.test.load-scheduler.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.load-scheduler.idle-core */
const IDLE_CORE = 1;

/** @hime5 msch.test.load-scheduler.runs */
const RUNS = 100;

/** @hime5 msch.test.load-scheduler.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.load-scheduler.authority */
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

/** @hime5 msch.test.load-scheduler.low-idle */
const LOW_IDLE = 0.4;

/** @hime5 msch.test.load-scheduler.high-idle */
const HIGH_IDLE = 1.6;

/** @hime5 msch.test.load-scheduler.max-tasks */
const MAX_TASKS = 7;

/** @hime5 msch.test.load-scheduler.max-weight */
const MAX_WEIGHT = 9;

/** @hime5 msch.test.load-scheduler.max-running */
const MAX_RUNNING = 3;

/** @hime5 msch.test.load-scheduler.max-bytes */
const MAX_BYTES = 6;

/** @hime5 msch.test.load-scheduler.idle-levels */
const IDLE_LEVELS: readonly number[] = [NOTHING, LOW_IDLE, IDLE_CORE, HIGH_IDLE];

/** @hime5 msch.test.load-scheduler.states */
const STATES: readonly TaskState[] = ["waiting", "running", "passed", "failed", "skipped"];

/** @hime5 msch.test.load-scheduler.task-case */
interface TaskCase {
  readonly id: string;
  readonly dependsOn: readonly string[];
  readonly state: TaskState;
  readonly weight: number;
}

/** @hime5 msch.test.load-scheduler.board-case */
interface BoardCase {
  readonly tasks: readonly TaskCase[];
  readonly load: Load;
}

const idOf = (index: number): string => `task-${String(index)}`;

/** @hime5 msch.test.load-scheduler.load-arb */
const loadArb: Arbitrary<Load> = record({
  running: integer({ min: LOWEST, max: MAX_RUNNING }),
  idleCores: constantFrom(...IDLE_LEVELS),
  headroomBytes: integer({ min: LOWEST, max: MAX_BYTES }),
  expectedBytes: integer({ min: LOWEST, max: MAX_BYTES }),
});

/** @hime5 msch.test.load-scheduler.board-arb */
const boardArb: Arbitrary<BoardCase> = integer({ min: LOWEST, max: MAX_TASKS }).chain((count) => {
  const ids = pipe(Arr.makeBy(MAX_TASKS, idOf), Arr.take(count));
  const specs = pipe(
    ids,
    Arr.map((id, index) =>
      record({
        id: constant(id),
        dependsOn: subarray(Arr.take(ids, index)),
        state: constantFrom(...STATES),
        weight: integer({ min: LOWEST, max: MAX_WEIGHT }),
      }),
    ),
  );
  return record({ tasks: tuple(...specs), load: loadArb });
});

const stateIn = (tasks: readonly TaskCase[], id: string): TaskState =>
  pipe(
    Arr.findFirst(tasks, (task) => task.id === id),
    Option.map((task) => task.state),
    Option.getOrElse((): TaskState => "passed"),
  );

const dependenciesPassed = (tasks: readonly TaskCase[], task: TaskCase): boolean =>
  pipe(
    task.dependsOn,
    Arr.every((dependency) => stateIn(tasks, dependency) === "passed"),
  );

const highestFirst = Order.mapInput(Order.flip(Order.Number), (task: TaskCase) => task.weight);

const byId = Order.mapInput(Order.String, (task: TaskCase) => task.id);

const readyIn = (tasks: readonly TaskCase[]): readonly string[] =>
  pipe(
    tasks,
    Arr.filter((task) => task.state === "waiting" && dependenciesPassed(tasks, task)),
    Arr.sortBy(highestFirst, byId),
    Arr.map((task) => task.id),
  );

const blockedIn = (tasks: readonly TaskCase[]): readonly string[] =>
  pipe(
    tasks,
    Arr.filter((task) =>
      pipe(
        task.dependsOn,
        Arr.some((dependency) => ["failed", "skipped"].includes(stateIn(tasks, dependency))),
      ),
    ),
    Arr.map((task) => task.id),
  );

const weightIn =
  (tasks: readonly TaskCase[]) =>
  (id: string): number =>
    pipe(
      Arr.findFirst(tasks, (task) => task.id === id),
      Option.map((task) => task.weight),
      Option.getOrElse(() => NOTHING),
    );

const admittedBy = (load: Load): boolean => {
  if (load.running === NOTHING) {
    return true;
  }
  return load.idleCores >= IDLE_CORE && load.headroomBytes >= load.expectedBytes;
};

oracleProperty({
  id: "verify.load-scheduler-admission",
  owns: [
    "src/cli/verify-workspace/load-scheduler.ts#ready",
    "src/cli/verify-workspace/load-scheduler.ts#blocked",
    "src/cli/verify-workspace/load-scheduler.ts#admits",
  ],
  law: {
    statement:
      "For any task board, ready lists exactly the waiting tasks whose dependencies all passed, highest rank first and ties by name; blocked is true exactly for tasks that depend on a failed or skipped task; and a task is admitted exactly when nothing runs, or when at least one core is idle and the free memory covers the memory the task is expected to need.",
    authority: AUTHORITY,
    limits:
      "Assumes dependencies point to tasks that appear on the board and a CPU and memory reading that is already taken.",
  },
  histories: {
    arbitrary: boardArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (input) => ({
    ready: readyIn(input.tasks),
    blocked: blockedIn(input.tasks),
    admitted: admittedBy(input.load),
  }),
  driver: (input, observe) => {
    const board: Board = {
      dependsOn: new Map(
        pipe(
          input.tasks,
          Arr.map((task): readonly [string, readonly string[]] => [task.id, task.dependsOn]),
        ),
      ),
      states: new Map(
        pipe(
          input.tasks,
          Arr.map((task): readonly [string, TaskState] => [task.id, task.state]),
        ),
      ),
      rankOf: weightIn(input.tasks),
    };
    observe("ready", ready(board));
    observe(
      "blocked",
      pipe(
        input.tasks,
        Arr.map((task) => task.id),
        Arr.filter((id) => blocked(board, id)),
      ),
    );
    observe("admitted", admits(input.load));
  },
  check: (_input, observations, expected): Verdict =>
    differs(
      "ready",
      "ready tasks are the waiting ones whose dependencies passed, highest rank first",
      observedAt(observations, "ready"),
      expected.ready,
    ) ??
    differs(
      "blocked",
      "a task is blocked exactly when a dependency failed or was skipped",
      observedAt(observations, "blocked"),
      expected.blocked,
    ) ??
    differs(
      "admitted",
      "a task starts when nothing runs, or when a core is idle and the memory suffices",
      observedAt(observations, "admitted"),
      expected.admitted,
    ) ??
    pass,
});

/** @hime5 msch.test.load-scheduler.rank-authority */
const RANK_AUTHORITY =
  "the upward rank of list scheduling, the longest path from a task to the end of the graph, chosen for msch verify on 2026-12-20";

const dependentsIn = (tasks: readonly TaskCase[], id: string): readonly TaskCase[] =>
  pipe(
    tasks,
    Arr.filter((task) => Arr.contains(task.dependsOn, id)),
  );

const dependsOnIn = (tasks: readonly TaskCase[]): ReadonlyMap<string, readonly string[]> =>
  new Map(
    pipe(
      tasks,
      Arr.map((task): readonly [string, readonly string[]] => [task.id, task.dependsOn]),
    ),
  );

const weightOfPath = (path: readonly TaskCase[]): number =>
  Num.sumAll(
    pipe(
      path,
      Arr.map((step) => step.weight),
    ),
  );

const pathsFrom = (tasks: readonly TaskCase[], task: TaskCase): readonly (readonly TaskCase[])[] =>
  Arr.matchLeft(dependentsIn(tasks, task.id), {
    onEmpty: () => [[task]],
    onNonEmpty: (first, rest) =>
      pipe(
        [first, ...rest],
        Arr.flatMap((dependent) => pathsFrom(tasks, dependent)),
        Arr.map((path) => [task, ...path]),
      ),
  });

const longestPathIn = (tasks: readonly TaskCase[], task: TaskCase): number =>
  Arr.match(
    pipe(
      pathsFrom(tasks, task),
      Arr.map((path) => weightOfPath(path)),
    ),
    {
      onEmpty: () => NOTHING,
      onNonEmpty: (weights) => Arr.max(weights, Num.Order),
    },
  );

oracleProperty({
  id: "verify.load-scheduler-rank",
  owns: ["src/cli/verify-workspace/load-scheduler.ts#rankedBy"],
  law: {
    statement:
      "For any acyclic task graph with weights, the rank of a task is the largest total weight along any path that starts at the task and follows the tasks that depend on it.",
    authority: RANK_AUTHORITY,
    limits:
      "Assumes an acyclic graph, which Vite Task guarantees, whose dependencies point to tasks on the graph, and weights that are not negative.",
  },
  histories: {
    arbitrary: boardArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (input) =>
    pipe(
      input.tasks,
      Arr.map((task) => longestPathIn(input.tasks, task)),
    ),
  driver: (input, observe) => {
    const rankOf = rankedBy(dependsOnIn(input.tasks), weightIn(input.tasks));
    observe(
      "ranks",
      pipe(
        input.tasks,
        Arr.map((task) => rankOf(task.id)),
      ),
    );
  },
  check: (_input, observations, expected): Verdict =>
    differs(
      "ranks",
      "a task ranks by the heaviest path through the tasks that wait for it",
      observedAt(observations, "ranks"),
      expected,
    ) ?? pass,
});

/** @hime5 msch.test.load-scheduler.admission-authority */
const ADMISSION_AUTHORITY =
  "the admission of several tasks in one decision, reserving one core and the expected memory for each started task, approved by the owner on 2026-12-20";

/** @hime5 msch.test.load-scheduler.max-idle */
const MAX_IDLE = 4;

/** @hime5 msch.test.load-scheduler.max-headroom */
const MAX_HEADROOM = 18;

/** @hime5 msch.test.load-scheduler.admission-case */
interface AdmissionCase {
  readonly candidates: readonly string[];
  readonly capacity: Capacity;
  readonly expected: readonly number[];
}

/** @hime5 msch.test.load-scheduler.admission-arb */
const admissionArb: Arbitrary<AdmissionCase> = record({
  candidates: shuffledSubarray(Arr.makeBy(MAX_TASKS, idOf)),
  capacity: record({
    running: integer({ min: LOWEST, max: MAX_RUNNING }),
    idleCores: constantFrom(...IDLE_LEVELS, MAX_IDLE - LOW_IDLE, MAX_IDLE),
    headroomBytes: integer({ min: LOWEST, max: MAX_HEADROOM }),
  }),
  expected: array(integer({ min: LOWEST, max: MAX_BYTES }), {
    minLength: MAX_TASKS,
    maxLength: MAX_TASKS,
  }),
});

const expectedIn =
  (input: AdmissionCase) =>
  (id: string): number =>
    pipe(
      Arr.findFirstIndex(Arr.makeBy(MAX_TASKS, idOf), (candidate) => candidate === id),
      Option.flatMap((index) => Arr.get(input.expected, index)),
      Option.getOrElse(() => NOTHING),
    );

const fitsAfter = (input: AdmissionCase, before: readonly string[], id: string): boolean => {
  const taken = before.length;
  const reserved = Num.sumAll(
    pipe(
      before,
      Arr.map((earlier) => expectedIn(input)(earlier)),
    ),
  );
  if (input.capacity.running + taken === NOTHING) {
    return true;
  }
  return (
    input.capacity.idleCores - taken >= IDLE_CORE &&
    input.capacity.headroomBytes - reserved >= expectedIn(input)(id)
  );
};

const admittedModel = (input: AdmissionCase): readonly string[] => {
  const none: readonly string[] = [];
  return Arr.reduce(input.candidates, none, (before, id) => {
    if (fitsAfter(input, before, id)) {
      return [...before, id];
    }
    return before;
  });
};

oracleProperty({
  id: "verify.load-scheduler-admitted-in",
  owns: ["src/cli/verify-workspace/load-scheduler.ts#admittedIn"],
  law: {
    statement:
      "For any ordered candidates and capacity, admittedIn keeps the candidate order and admits a candidate exactly when nothing runs and nothing was admitted before it, or when, after one core and the expected memory are reserved for each candidate admitted before it, at least one core stays idle and the remaining memory covers the memory the candidate is expected to need.",
    authority: ADMISSION_AUTHORITY,
    limits:
      "Assumes a CPU and memory reading that is already taken, and that each task started in the decision uses one core until the next reading.",
  },
  histories: {
    arbitrary: admissionArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (input) => admittedModel(input),
  driver: (input, observe) => {
    observe("admitted", admittedIn(input.candidates, input.capacity, expectedIn(input)));
  },
  check: (_input, observations, expected): Verdict =>
    differs(
      "admitted",
      "candidates start in order while a core and the reserved memory remain",
      observedAt(observations, "admitted"),
      expected,
    ) ?? pass,
});
