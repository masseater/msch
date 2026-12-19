import { availableParallelism, cpus } from "node:os";

import { Array as Arr, Number as Num, Option, Order, pipe } from "effect";

/** @hime5 msch.load-scheduler.none */
const NONE = 0;

/** @hime5 msch.load-scheduler.one-core */
const ONE_CORE = 1;

/** @hime5 msch.load-scheduler.middle */
const MIDDLE = 2;

/** @hime5 msch.load-scheduler.task-state */
export type TaskState = "waiting" | "running" | "passed" | "failed" | "skipped";

/** @hime5 msch.load-scheduler.board */
export interface Board {
  readonly dependsOn: ReadonlyMap<string, readonly string[]>;
  readonly states: ReadonlyMap<string, TaskState>;
  readonly weightOf: (task: string) => number;
}

/** @hime5 msch.load-scheduler.cpu-sample */
export interface CpuSample {
  readonly idle: number;
  readonly total: number;
}

/** @hime5 msch.load-scheduler.load */
export interface Load {
  readonly running: number;
  readonly idleCores: number;
  readonly headroomBytes: number;
  readonly expectedBytes: number;
}

const stateOf = (board: Board, task: string): TaskState => board.states.get(task) ?? "passed";

const dependenciesOf = (board: Board, task: string): readonly string[] =>
  board.dependsOn.get(task) ?? [];

const isFailure = (state: TaskState): boolean => state === "failed" || state === "skipped";

export const blocked = (board: Board, task: string): boolean =>
  Arr.some(dependenciesOf(board, task), (dependency) => isFailure(stateOf(board, dependency)));

const dependenciesPassed = (board: Board, task: string): boolean =>
  Arr.every(dependenciesOf(board, task), (dependency) => stateOf(board, dependency) === "passed");

const heaviestFirst = (weightOf: (task: string) => number): Order.Order<string> =>
  Order.combine(Order.mapInput(Order.flip(Order.Number), weightOf), Order.String);

export const ready = (board: Board): readonly string[] =>
  pipe(
    [...board.states],
    Arr.filter(([task, state]) => state === "waiting" && dependenciesPassed(board, task)),
    Arr.map(([task]) => task),
    Arr.sortBy(heaviestFirst(board.weightOf)),
  );

export const idsIn = (board: Board, wanted: TaskState): readonly string[] =>
  pipe(
    [...board.states],
    Arr.filter(([, state]) => state === wanted),
    Arr.map(([task]) => task),
  );

export const withState = (board: Board, task: string, state: TaskState): Board => ({
  ...board,
  states: new Map([...board.states, [task, state]]),
});

export const withoutKey = <Value>(
  map: ReadonlyMap<string, Value>,
  key: string,
): ReadonlyMap<string, Value> =>
  new Map(
    pipe(
      [...map],
      Arr.filter(([name]) => name !== key),
    ),
  );

export const admits = ({ running, idleCores, headroomBytes, expectedBytes }: Load): boolean =>
  running === NONE || (idleCores >= ONE_CORE && headroomBytes >= expectedBytes);

export const median = (values: readonly number[], fallback: number): number =>
  pipe(
    values,
    Arr.sortBy(Order.Number),
    (sorted) => Arr.get(sorted, Math.floor(sorted.length / MIDDLE)),
    Option.getOrElse(() => fallback),
  );

const visited = <Node>(
  next: (node: Node) => readonly Node[],
  frontier: readonly Node[],
  seen: ReadonlySet<Node>,
): ReadonlySet<Node> =>
  Arr.matchLeft(frontier, {
    onEmpty: () => seen,
    onNonEmpty: (node, rest) => {
      if (seen.has(node)) {
        return visited(next, rest, seen);
      }
      return visited(next, [...rest, ...next(node)], new Set([...seen, node]));
    },
  });

export const reachable = <Node>(
  next: (node: Node) => readonly Node[],
  start: readonly Node[],
): ReadonlySet<Node> => visited(next, start, new Set<Node>());

const busyTime = (times: ReturnType<typeof cpus>[number]["times"]): number =>
  times.user + times.nice + times.sys + times.irq;

export const sampleCpu = (): CpuSample => {
  const times = pipe(
    cpus(),
    Arr.map((cpu) => cpu.times),
  );
  const idle = Num.sumAll(
    pipe(
      times,
      Arr.map((time) => time.idle),
    ),
  );
  const busy = Num.sumAll(
    pipe(
      times,
      Arr.map((time) => busyTime(time)),
    ),
  );
  return { idle, total: idle + busy };
};

export const idleCoresBetween = (before: CpuSample, after: CpuSample): number => {
  const elapsed = after.total - before.total;
  if (elapsed <= NONE) {
    return NONE;
  }
  return (availableParallelism() * (after.idle - before.idle)) / elapsed;
};
