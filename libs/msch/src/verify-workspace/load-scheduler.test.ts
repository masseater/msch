import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option, Order, pipe } from "effect";
import { constant, constantFrom, integer, record, subarray, tuple } from "fast-check";
import type { Arbitrary } from "fast-check";

import { admits, blocked, ready } from "./load-scheduler.ts";
import type { Board, Load, TaskState } from "./load-scheduler.ts";

/** @hime5 msch.test.load-scheduler.zero */
const ZERO = 0;

/** @hime5 msch.test.load-scheduler.one */
const ONE = 1;

/** @hime5 msch.test.load-scheduler.runs */
const RUNS = 100;

/** @hime5 msch.test.load-scheduler.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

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
const IDLE_LEVELS: readonly number[] = [ZERO, LOW_IDLE, ONE, HIGH_IDLE];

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
  running: integer({ min: ZERO, max: MAX_RUNNING }),
  idleCores: constantFrom(...IDLE_LEVELS),
  headroomBytes: integer({ min: ZERO, max: MAX_BYTES }),
  expectedBytes: integer({ min: ZERO, max: MAX_BYTES }),
});

/** @hime5 msch.test.load-scheduler.board-arb */
const boardArb: Arbitrary<BoardCase> = integer({ min: ZERO, max: MAX_TASKS }).chain((count) => {
  const ids = pipe(Arr.makeBy(MAX_TASKS, idOf), Arr.take(count));
  const specs = pipe(
    ids,
    Arr.map((id, index) =>
      record({
        id: constant(id),
        dependsOn: subarray(Arr.take(ids, index)),
        state: constantFrom(...STATES),
        weight: integer({ min: ZERO, max: MAX_WEIGHT }),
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

/** @hime5 msch.test.load-scheduler.heaviest-first */
const heaviestFirst = Order.mapInput(Order.flip(Order.Number), (task: TaskCase) => task.weight);

/** @hime5 msch.test.load-scheduler.by-id */
const byId = Order.mapInput(Order.String, (task: TaskCase) => task.id);

const readyIn = (tasks: readonly TaskCase[]): readonly string[] =>
  pipe(
    tasks,
    Arr.filter((task) => task.state === "waiting" && dependenciesPassed(tasks, task)),
    Arr.sortBy(heaviestFirst, byId),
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

const admittedBy = (load: Load): boolean => {
  if (load.running === ZERO) {
    return true;
  }
  return load.idleCores >= ONE && load.headroomBytes >= load.expectedBytes;
};

oracleProperty({
  id: "verify.load-scheduler-admission",
  owns: [
    "src/verify-workspace/load-scheduler.ts#ready",
    "src/verify-workspace/load-scheduler.ts#blocked",
    "src/verify-workspace/load-scheduler.ts#admits",
  ],
  law: {
    statement:
      "For any task board, ready lists exactly the waiting tasks whose dependencies all passed, heaviest first and ties by name; blocked is true exactly for tasks that depend on a failed or skipped task; and a task is admitted exactly when nothing runs, or when at least one core is idle and the free memory covers the memory the task is expected to need.",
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
      weightOf: (id) =>
        pipe(
          Arr.findFirst(input.tasks, (task) => task.id === id),
          Option.map((task) => task.weight),
          Option.getOrElse(() => ZERO),
        ),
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
      "ready tasks are the waiting ones whose dependencies passed, heaviest first",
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
