import { mschCache } from "@r_masseater/msch-workspace/cache-directory";
import { run } from "@r_masseater/node-repo/process";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, pipe } from "effect";

import { planOf } from "./run-plan.ts";
import { jsonText, numbersFromText } from "./verify-json.ts";
import type { NumberRecord } from "./verify-json.ts";
import { closureOf, partition, rootsOf, shardTasks } from "./verify-plan.ts";
import type { Plan, ScheduledTask, Slice } from "./verify-plan.ts";
import { planWithTasks, sliceOf, withoutPlan } from "./verify-refusals.ts";

/** @hime5 msch.verify-scope.nothing */
const NOTHING = 0;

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

/** @hime5 msch.verify-scope.launch */
export interface Launch {
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
}

/** @hime5 msch.verify-scope.assigned */
interface Assigned {
  readonly assignment: readonly (readonly string[])[];
  readonly tasks: readonly ScheduledTask[];
}

/** @hime5 msch.verify-scope.scope */
export interface Scope extends Assigned {
  readonly plan: Plan;
  readonly durations: NumberRecord;
  readonly slice: Option.Option<Slice>;
}

/** @hime5 msch.verify-scope.input */
interface ScopeInput extends Omit<Scope, keyof Assigned> {
  readonly verifyTask: string;
}

/** @hime5 msch.verify-scope.report */
export interface Report {
  readonly file: string;
  readonly scope: Pick<Scope, "assignment" | "slice">;
  readonly verifyTask: string;
  readonly launch: Launch;
  readonly notRun: readonly string[];
}

const planFor = Effect.fn(function* planFor(verifyTask: string, launch: Launch) {
  const text = yield* run("vp", ["run", "--dry-run", "--json", verifyTask], launch);
  return yield* Option.match(planOf(text), {
    onNone: () => withoutPlan(verifyTask, text),
    onSome: (plan) => planWithTasks(plan, verifyTask),
  });
});

const lastDurations = (plan: Plan, slice: Option.Option<Slice>): NumberRecord => {
  if (Option.isSome(slice)) {
    return {};
  }
  return pipe(
    plan,
    Rec.map((planned) => planned.durationMs),
  );
};

const durationsIn = Effect.fn(function* durationsIn(file: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.resolve(file));
  return yield* Option.match(text, {
    onNone: () => Effect.succeed<NumberRecord>({}),
    onSome: numbersFromText(file),
  });
});

export const peaksFile = Effect.fn(function* peaksFile() {
  const files = yield* RepositoryFiles;
  return files.join(files.resolve("."), ...mschCache(), PEAKS_FILE);
});

export const savedPeaks = Effect.fn(function* savedPeaks(file: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(file);
  return yield* Option.match(text, {
    onNone: () => Effect.succeed<NumberRecord>({}),
    onSome: numbersFromText(file),
  });
});

const durationOf = (plan: Plan, task: string): readonly [string, number] => [
  task,
  pipe(
    Rec.get(plan, task),
    Option.map((planned) => planned.durationMs),
    Option.getOrElse(() => NOTHING),
  ),
];

const measured = (plan: Plan, roots: readonly string[]): NumberRecord =>
  pipe(
    roots,
    Arr.flatMap((root) => [...closureOf(plan, root)]),
    Arr.dedupe,
    Arr.map((task) => durationOf(plan, task)),
    Rec.fromEntries,
  );

const shareOf = Effect.fn(function* shareOf(index: number, report: Report) {
  const files = yield* RepositoryFiles;
  const { assignment } = report.scope;
  const after = yield* planFor(report.verifyTask, report.launch);
  const digest = yield* files.hash(jsonText(assignment));
  const roots = Option.getOrElse(Arr.get(assignment, index), (): readonly string[] => []);
  const durations = measured(after, roots);
  return { shard: index, shards: assignment.length, assignment: digest, durations };
});

/** @internal */
export const reported = Effect.fn(function* reported(report: Report) {
  const files = yield* RepositoryFiles;
  const share = yield* Option.match(report.scope.slice, {
    onNone: () => Effect.succeed({}),
    onSome: ({ index }) => shareOf(index, report),
  });
  const text = jsonText({ ...share, notRun: report.notRun });
  yield* files.writeFile(files.resolve(report.file), text);
});

const assignedIn = ({ verifyTask, plan, durations, slice }: ScopeInput): Assigned =>
  Option.match(slice, {
    onNone: () => {
      const roots = rootsOf(plan, verifyTask);
      return { assignment: [], tasks: shardTasks({ plan, verifyTask, roots, slice }) };
    },
    onSome: ({ index, count }) => {
      const assignment = partition({ plan, durations, count, verifyTask });
      const roots = Option.getOrElse(Arr.get(assignment, index), (): readonly string[] => []);
      return { assignment, tasks: shardTasks({ plan, verifyTask, roots, slice }) };
    },
  });

/** @internal */
export const scopeFor = Effect.fn(function* scopeFor(input: VerifyInput, launch: Launch) {
  const verifyTask = input.task;
  const slice = yield* sliceOf(input.shard, input.shards);
  const plan = yield* planFor(verifyTask, launch);
  const durations = yield* Option.match(input.durations, {
    onNone: () => Effect.succeed(lastDurations(plan, slice)),
    onSome: durationsIn,
  });
  const assigned = assignedIn({ verifyTask, plan, durations, slice });
  const scope: Scope = { ...assigned, plan, durations, slice };
  return scope;
});
