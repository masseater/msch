import { TASK_NAMES, USAGE_TASK } from "@r_masseater/msch-vocabulary";
import {
  Array as Arr,
  Number as Num,
  Option,
  Order,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

import { median, rankedBy, reachable } from "./load-scheduler.ts";
import type { Board, TaskState } from "./load-scheduler.ts";
import type { NumberRecord } from "./verify-json.ts";

/** @hime5 msch.verify-plan.no-time */
const NO_TIME = 0;

/** @hime5 msch.verify-plan.start */
const START = 0;

/** @hime5 msch.verify-plan.unsharded-parts */
const UNSHARDED_PARTS = 1;

/** @hime5 msch.verify-plan.unknown-duration */
const UNKNOWN_DURATION = 1;

/** @hime5 msch.verify-plan.step */
const STEP = 1;

/** @hime5 msch.verify-plan.separator */
const SEPARATOR = "#";

/** @hime5 msch.verify-plan.sliced-task */
const SLICED_TASK = TASK_NAMES.test;

/** @hime5 msch.verify-plan.planned-task */
export interface PlannedTask {
  readonly dependsOn: readonly string[];
  readonly durationMs: number;
  readonly runs: boolean;
}

/** @hime5 msch.verify-plan.plan */
export type Plan = Readonly<Record<string, PlannedTask>>;

/** @hime5 msch.verify-plan.split */
export interface Split {
  readonly plan: Plan;
  readonly durations: NumberRecord;
  readonly count: number;
  readonly verifyTask: string;
}

/** @hime5 msch.verify-plan.slice */
export interface Slice {
  readonly index: number;
  readonly count: number;
}

/** @hime5 msch.verify-plan.scheduled-task */
export interface ScheduledTask {
  readonly id: string;
  readonly args: readonly string[];
}

/** @hime5 msch.verify-plan.shard-scope */
export interface ShardScope {
  readonly plan: Plan;
  readonly verifyTask: string;
  readonly roots: readonly string[];
  readonly slice: Option.Option<Slice>;
}

/** @hime5 msch.verify-plan.shard */
interface Shard {
  readonly roots: readonly string[];
  readonly load: number;
}

/** @hime5 msch.verify-plan.root-group */
interface RootGroup {
  readonly roots: readonly string[];
  readonly tasks: ReadonlySet<string>;
}

/** @hime5 msch.verify-plan.weighted */
interface Weighted {
  readonly roots: readonly string[];
  readonly weight: number;
}

/** @hime5 msch.verify-plan.shard-load */
interface ShardLoad {
  readonly index: number;
  readonly load: number;
}

/** @hime5 msch.verify-plan.weighing */
interface Weighing {
  readonly plan: Plan;
  readonly weightOf: (task: string) => number;
}

/** @hime5 msch.verify-plan.empty-shard */
const EMPTY_SHARD: Shard = { roots: [], load: NO_TIME };

export const dependenciesOf = (plan: Plan, id: string): readonly string[] =>
  pipe(
    Rec.get(plan, id),
    Option.map((task) => task.dependsOn),
    Option.getOrElse((): readonly string[] => []),
  );

export const closureOf = (plan: Plan, root: string): ReadonlySet<string> =>
  reachable((id: string) => dependenciesOf(plan, id), [root]);

const selectorOf = (id: string): readonly string[] => {
  const parts = Str.split(id, SEPARATOR);
  if (parts.length === UNSHARDED_PARTS) {
    return ["-w", id];
  }
  return [
    "--filter",
    `{./${Arr.join(Arr.initNonEmpty(parts), SEPARATOR)}}`,
    Arr.lastNonEmpty(parts),
  ];
};

const runsItself = (plan: Plan, id: string): boolean =>
  pipe(Rec.get(plan, id), Option.match({ onNone: () => true, onSome: (task) => task.runs }));

const expanded = (plan: Plan, id: string): readonly string[] => {
  if (runsItself(plan, id)) {
    return [id];
  }
  return pipe(
    dependenciesOf(plan, id),
    Arr.flatMap((dependency) => expanded(plan, dependency)),
  );
};

export const rootsOf = (plan: Plan, verifyTask: string): readonly string[] =>
  pipe(
    dependenciesOf(plan, verifyTask),
    Arr.flatMap((root) => expanded(plan, root)),
    Arr.dedupe,
  );

const isSliced = (plan: Plan, verifyTask: string): boolean =>
  Arr.contains(rootsOf(plan, verifyTask), SLICED_TASK);

const runnableDependencies = (plan: Plan, id: string): readonly string[] =>
  pipe(
    dependenciesOf(plan, id),
    Arr.flatMap((dependency) => expanded(plan, dependency)),
  );

const everyShardRoots = (plan: Plan, verifyTask: string): readonly string[] =>
  Arr.intersection(rootsOf(plan, verifyTask), [SLICED_TASK, USAGE_TASK]);

const oneShardRoots = (plan: Plan, verifyTask: string): readonly string[] => {
  const repeated = everyShardRoots(plan, verifyTask);
  const metered = pipe(
    Arr.intersection(repeated, [USAGE_TASK]),
    Arr.flatMap((usage) => runnableDependencies(plan, usage)),
  );
  return pipe([...rootsOf(plan, verifyTask), ...metered], Arr.dedupe, Arr.difference(repeated));
};

export const weigher = (durations: NumberRecord): ((task: string) => number) => {
  const known = pipe(
    durations,
    Rec.filter((duration) => duration > NO_TIME),
  );
  const fallback = median(Rec.values(known), UNKNOWN_DURATION);
  return (task) =>
    pipe(
      Rec.get(known, task),
      Option.getOrElse(() => fallback),
    );
};

const byWeight = Order.mapInput(Order.flip(Order.Number), (entry: Weighted) => entry.weight);

const byRoots = Order.mapInput(Arr.makeOrder(Order.String), (entry: Weighted) => entry.roots);

const sharedTasks = (plan: Plan, verifyTask: string): ReadonlySet<string> => {
  if (isSliced(plan, verifyTask)) {
    return closureOf(plan, SLICED_TASK);
  }
  return new Set<string>();
};

const ownTasks = (plan: Plan, root: string, shared: ReadonlySet<string>): ReadonlySet<string> =>
  new Set(
    pipe(
      [...closureOf(plan, root)],
      Arr.filter((task) => !shared.has(task)),
    ),
  );

const overlaps = (group: RootGroup, tasks: ReadonlySet<string>): boolean =>
  pipe(
    [...tasks],
    Arr.some((task) => group.tasks.has(task)),
  );

const joined = (
  groups: readonly RootGroup[],
  root: string,
  tasks: ReadonlySet<string>,
): readonly RootGroup[] => {
  const touching = pipe(
    groups,
    Arr.filter((group) => overlaps(group, tasks)),
  );
  const apart = pipe(
    groups,
    Arr.filter((group) => !overlaps(group, tasks)),
  );
  const touchingRoots = pipe(
    touching,
    Arr.flatMap((group) => group.roots),
  );
  const touchingTasks = pipe(
    touching,
    Arr.flatMap((group) => [...group.tasks]),
  );
  const merged: RootGroup = {
    roots: [root, ...touchingRoots],
    tasks: new Set([...tasks, ...touchingTasks]),
  };
  return [...apart, merged];
};

const groupsOf = (plan: Plan, verifyTask: string): readonly RootGroup[] => {
  const shared = sharedTasks(plan, verifyTask);
  const none: readonly RootGroup[] = [];
  return Arr.reduce(oneShardRoots(plan, verifyTask), none, (groups, root) =>
    joined(groups, root, ownTasks(plan, root, shared)),
  );
};

const weighed = (weighing: Weighing, group: RootGroup): Weighted => ({
  roots: Arr.sort(group.roots, Order.String),
  weight: Num.sumAll(
    pipe(
      [...group.tasks],
      Arr.map((task) => weighing.weightOf(task)),
    ),
  ),
});

const heaviestFirst = (weighing: Weighing, verifyTask: string): readonly Weighted[] =>
  pipe(
    groupsOf(weighing.plan, verifyTask),
    Arr.map((group) => weighed(weighing, group)),
    Arr.sortBy(byWeight, byRoots),
  );

const byLoad = Order.mapInput(Order.Number, (entry: ShardLoad) => entry.load);

const byIndex = Order.mapInput(Order.Number, (entry: ShardLoad) => entry.index);

const lightest = (shards: readonly Shard[]): number =>
  pipe(
    shards,
    Arr.map((shard, index) => ({ index, load: shard.load })),
    Arr.sortBy(byLoad, byIndex),
    Arr.head,
    Option.match({ onNone: () => START, onSome: ({ index }) => index }),
  );

const placedIn = (shard: Shard, group: Weighted): Shard => ({
  roots: [...shard.roots, ...group.roots],
  load: shard.load + group.weight,
});

const placed = (shards: readonly Shard[], group: Weighted): readonly Shard[] =>
  pipe(
    Arr.modify(shards, lightest(shards), (shard) => placedIn(shard, group)),
    Option.getOrElse(() => shards),
  );

export const partition = ({
  plan,
  durations,
  count,
  verifyTask,
}: Split): readonly (readonly string[])[] => {
  const weighing: Weighing = { plan, weightOf: weigher(durations) };
  const initial: readonly Shard[] = Arr.makeBy(count, () => EMPTY_SHARD);
  const shards = Arr.reduce(heaviestFirst(weighing, verifyTask), initial, (current, group) =>
    placed(current, group),
  );
  return pipe(
    shards,
    Arr.map((shard) => pipe(shard.roots, Arr.sortBy(Order.String))),
  );
};

export const slicedRun = ({ index, count }: Slice): readonly string[] => [
  "-w",
  SLICED_TASK,
  `--shard=${String(index + STEP)}/${String(count)}`,
];

const argsOf = (id: string, slice: Option.Option<Slice>): readonly string[] => {
  if (id === SLICED_TASK && Option.isSome(slice)) {
    return slicedRun(slice.value);
  }
  return selectorOf(id);
};

const testSliceOf = ({ plan, verifyTask, slice }: ShardScope): Option.Option<Slice> =>
  pipe(
    slice,
    Option.filter(() => isSliced(plan, verifyTask)),
  );

const runnableClosure = (plan: Plan, root: string): readonly string[] =>
  pipe(
    [...closureOf(plan, root)],
    Arr.filter((id) => runsItself(plan, id)),
  );

const repeatedTasks = ({ plan, verifyTask, slice }: ShardScope): readonly string[] => {
  if (Option.isNone(slice)) {
    return [];
  }
  return pipe(
    everyShardRoots(plan, verifyTask),
    Arr.flatMap((root) => {
      if (root === SLICED_TASK) {
        return runnableClosure(plan, root);
      }
      return [root];
    }),
  );
};

export const shardTasks = (scope: ShardScope): readonly ScheduledTask[] => {
  const slice = testSliceOf(scope);
  return pipe(
    scope.roots,
    Arr.flatMap((root) => runnableClosure(scope.plan, root)),
    Arr.appendAll(repeatedTasks(scope)),
    Arr.dedupe,
    Arr.map((id) => ({ id, args: argsOf(id, slice) })),
  );
};

export const boardOf = (
  plan: Plan,
  tasks: readonly ScheduledTask[],
  weightOf: (task: string) => number,
): Board => {
  const ids = new Set(
    pipe(
      tasks,
      Arr.map(({ id }) => id),
    ),
  );
  const dependencies = pipe(
    tasks,
    Arr.map(({ id }): readonly [string, readonly string[]] => [
      id,
      pipe(
        runnableDependencies(plan, id),
        Arr.filter((dependency) => ids.has(dependency)),
      ),
    ]),
  );
  const states = pipe(
    tasks,
    Arr.map(({ id }): readonly [string, TaskState] => [id, "waiting"]),
  );
  const dependsOn = new Map(dependencies);
  return { dependsOn, states: new Map(states), rankOf: rankedBy(dependsOn, weightOf) };
};
