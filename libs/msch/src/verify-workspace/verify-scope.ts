import { outputOf } from "@r_masseater/node-repo/process";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, pipe } from "effect";

import { MSCH_CACHE } from "#/cache-directory.ts";

import { jsonText, numbersFromText } from "./verify-json.ts";
import type { Peaks } from "./verify-memory.ts";
import { closureOf, partition, planOf, rootsOf, shardTasks } from "./verify-plan.ts";
import type { Durations, Plan, ScheduledTask, Slice } from "./verify-plan.ts";

/** @hime5 msch.verify-scope.none */
const NONE = 0;

/** @hime5 msch.verify-scope.one */
const ONE = 1;

/** @hime5 msch.verify-scope.peaks-file */
const PEAKS_FILE = "verify-weights.json";

/** @hime5 msch.verify-scope.verify-input */
export interface VerifyInput {
  readonly task: string;
  readonly shard: Option.Option<number>;
  readonly shards: number;
  readonly durations: Option.Option<string>;
  readonly report: Option.Option<string>;
}

/** @hime5 msch.verify-scope.scope */
export interface Scope {
  readonly assignment: readonly (readonly string[])[];
  readonly tasks: readonly ScheduledTask[];
}

/** @hime5 msch.verify-scope.scope-input */
export interface ScopeInput {
  readonly input: VerifyInput;
  readonly plan: Plan;
  readonly durations: Durations;
}

/** @hime5 msch.verify-scope.shard-report */
export interface ShardReport {
  readonly file: string;
  readonly index: number;
  readonly assignment: readonly (readonly string[])[];
  readonly verifyTask: string;
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
}

/** @internal */
export const planFor = Effect.fn(function* planFor(
  verifyTask: string,
  cwd: string,
  env: Readonly<Record<string, string>>,
) {
  const text = yield* outputOf({
    command: "vp",
    args: ["run", "--dry-run", "--json", verifyTask],
    cwd,
    env,
  });
  return planOf(text);
});

export const durationsFrom = Effect.fn(function* durationsFrom(
  file: Option.Option<string>,
  plan: Plan,
) {
  const files = yield* RepositoryFiles;
  if (Option.isNone(file)) {
    return pipe(
      plan,
      Rec.map((planned): number => planned.durationMs),
    ) satisfies Durations;
  }
  const text = yield* files.readFile(files.resolve(file.value));
  return Option.match(text, { onNone: (): Durations => ({}), onSome: numbersFromText });
});

export const peaksFile = Effect.fn(function* peaksFile() {
  const files = yield* RepositoryFiles;
  return files.join(files.resolve("."), ...MSCH_CACHE, PEAKS_FILE);
});

export const savedPeaks = Effect.fn(function* savedPeaks(file: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(file);
  return Option.match(text, { onNone: (): Peaks => ({}), onSome: numbersFromText });
});

const durationOf = (plan: Plan, task: string): readonly [string, number] => [
  task,
  pipe(
    Rec.get(plan, task),
    Option.map((planned) => planned.durationMs),
    Option.getOrElse(() => NONE),
  ),
];

const measured = (plan: Plan, roots: readonly string[]): Durations =>
  pipe(
    roots,
    Arr.flatMap((root) => [...closureOf(plan, root)]),
    Arr.dedupe,
    Arr.map((task) => durationOf(plan, task)),
    Rec.fromEntries,
  );

/** @internal */
export const reported = Effect.fn(function* reported({
  file,
  index,
  assignment,
  verifyTask,
  cwd,
  env,
}: ShardReport) {
  const files = yield* RepositoryFiles;
  const after = yield* planFor(verifyTask, cwd, env);
  const digest = yield* files.hash(jsonText(assignment));
  const roots = Option.getOrElse(Arr.get(assignment, index), (): readonly string[] => []);
  const durations = measured(after, roots);
  yield* files.writeFile(
    files.resolve(file),
    jsonText({
      shard: index,
      shards: assignment.length,
      assignment: digest,
      durations,
    }),
  );
});

export const scopeOf = ({ input, plan, durations }: ScopeInput): Scope => {
  if (input.shards <= ONE) {
    const roots = rootsOf(plan, input.task);
    const slice = Option.none<Slice>();
    return { assignment: [], tasks: shardTasks({ plan, verifyTask: input.task, roots, slice }) };
  }
  const index = Option.getOrElse(input.shard, () => NONE);
  const assignment = partition({ plan, durations, count: input.shards, verifyTask: input.task });
  const roots = Option.getOrElse(Arr.get(assignment, index), (): readonly string[] => []);
  const slice = Option.some<Slice>({ index, count: input.shards });
  return { assignment, tasks: shardTasks({ plan, verifyTask: input.task, roots, slice }) };
};
