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
import { fieldsOf, itemsOf, namesOf, parsedJson } from "./verify-json.ts";
import type { NumberRecord } from "./verify-json.ts";

/** @hime5 msch.verify-plan.none */
const NONE = 0;

/** @hime5 msch.verify-plan.one */
const ONE = 1;

/** @hime5 msch.verify-plan.separator */
const SEPARATOR = "#";

/** @hime5 msch.verify-plan.sliced-task */
const SLICED_TASK = "test";

/** @hime5 msch.verify-plan.planned-task */
export interface PlannedTask {
  readonly dependsOn: readonly string[];
  readonly durationMs: number;
  readonly runs: boolean;
}

/** @hime5 msch.verify-plan.plan */
export type Plan = Readonly<Record<string, PlannedTask>>;

/** @hime5 msch.verify-plan.durations */
export type Durations = NumberRecord;

/** @hime5 msch.verify-plan.split */
export interface Split {
  readonly plan: Plan;
  readonly durations: Durations;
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
const EMPTY_SHARD: Shard = { roots: [], load: NONE };

const at = (value: unknown, key: string): Option.Option<unknown> =>
  pipe(
    fieldsOf(value),
    Option.flatMap((fields) => Rec.get(fields, key)),
  );

const baselineOf = (step: unknown): number =>
  pipe(
    at(step, "cache"),
    Option.flatMap((cache) => at(cache, "baseline")),
    Option.flatMap((baseline) => at(baseline, "durationMs")),
    Option.filter((duration) => typeof duration === "number"),
    Option.getOrElse(() => NONE),
  );

const plannedTaskOf = (task: unknown): PlannedTask => {
  const dependsOn = pipe(
    at(task, "dependsOn"),
    Option.flatMap((names) => namesOf(names)),
    Option.getOrElse((): readonly string[] => []),
  );
  return pipe(
    at(task, "steps"),
    Option.flatMap((steps) => itemsOf(steps)),
    Option.match({
      onNone: () => ({ dependsOn, durationMs: NONE, runs: true }),
      onSome: (steps) => ({
        dependsOn,
        durationMs: Num.sumAll(
          pipe(
            steps,
            Arr.map((step) => baselineOf(step)),
          ),
        ),
        runs: steps.length > NONE,
      }),
    }),
  );
};

const planOfJson = (json: unknown): Plan =>
  pipe(
    at(json, "plan"),
    Option.flatMap((plan) => fieldsOf(plan)),
    Option.map(Rec.map((task) => plannedTaskOf(task))),
    Option.getOrElse((): Plan => ({})),
  );

export const planOf = (text: string): Plan =>
  pipe(
    parsedJson(text),
    Option.map(planOfJson),
    Option.getOrElse((): Plan => ({})),
  );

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
  if (parts.length === ONE) {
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

export const weigher = (durations: Durations): ((task: string) => number) => {
  const known = pipe(
    durations,
    Rec.filter((duration) => duration > NONE),
  );
  const fallback = median(Rec.values(known), ONE);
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
  const roots = pipe(
    rootsOf(plan, verifyTask),
    Arr.filter((root) => root !== SLICED_TASK),
  );
  return Arr.reduce(roots, none, (groups, root) =>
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
    Option.match({ onNone: () => NONE, onSome: ({ index }) => index }),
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
  `--shard=${String(index + ONE)}/${String(count)}`,
];

const argsOf = (id: string, slice: Option.Option<Slice>): readonly string[] => {
  if (id === SLICED_TASK && Option.isSome(slice)) {
    return slicedRun(slice.value);
  }
  return selectorOf(id);
};

const rootsWithTest = ({ plan, verifyTask, roots, slice }: ShardScope): readonly string[] => {
  if (Option.isNone(slice) || !isSliced(plan, verifyTask)) {
    return roots;
  }
  return [...roots, SLICED_TASK];
};

const runnableClosure = (plan: Plan, root: string): readonly string[] =>
  pipe(
    [...closureOf(plan, root)],
    Arr.filter((id) => runsItself(plan, id)),
  );

export const shardTasks = (scope: ShardScope): readonly ScheduledTask[] =>
  pipe(
    rootsWithTest(scope),
    Arr.flatMap((root) => runnableClosure(scope.plan, root)),
    Arr.dedupe,
    Arr.map((id) => ({ id, args: argsOf(id, scope.slice) })),
  );

const runnableDependencies = (plan: Plan, id: string): readonly string[] =>
  pipe(
    dependenciesOf(plan, id),
    Arr.flatMap((dependency) => expanded(plan, dependency)),
  );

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
