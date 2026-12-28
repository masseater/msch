import { keepOnly } from "@r_masseater/repo-kit/pass-records";
import { Array as Arr, Effect, Equal, Option, Record as Rec, Stdio, Stream, pipe } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import type { Invocation } from "./invocation.ts";
import { recordsOf } from "./records.ts";
import { snapshotOf, stampsOf } from "./snapshot.ts";
import type { Snapshot } from "./snapshot.ts";
import type { Keys, Unit } from "./units.ts";

/** @hime5 msch.attempt.success-code */
export const SUCCESS = 0;

/** @hime5 msch.attempt.list-separator */
export const LIST_SEPARATOR = ", ";

/** @hime5 msch.attempt.argument-separator */
const ARGUMENT_SEPARATOR = " ";

/** @hime5 msch.attempt.everything */
const EVERYTHING = "everything";

/** @hime5 msch.attempt.plan */
export interface Plan {
  readonly root: string;
  readonly invocation: Invocation;
  readonly before: Snapshot;
  readonly changed: readonly Unit[];
}

/** @hime5 msch.attempt.outcome */
interface Outcome {
  readonly code: number;
  readonly moved: readonly string[];
}

/** @hime5 msch.run-changed.execution-attempt */
export interface Attempt extends Outcome {
  readonly plan: Option.Option<Plan>;
}

/** @hime5 msch.attempt.nothing-ran */
const NOTHING_RAN: Outcome = { code: SUCCESS, moved: [] };

/** @internal */
export const report = Effect.fn(function* report(text: string) {
  const stdio = yield* Stdio.Stdio;
  yield* Stream.make(`msch changed: ${text}\n`).pipe(Stream.run(stdio.stderr()), Effect.orDie);
});

const keyOf = ({ key }: Unit): string => key;

const pathsOf = (units: readonly Unit[], changed: readonly Unit[]): readonly string[] => {
  if (changed.length === units.length) {
    return [];
  }
  return pipe(
    changed,
    Arr.flatMap(({ paths }) => paths),
  );
};

const namesOf = (units: readonly Unit[], changed: readonly Unit[]): string => {
  if (changed.length === units.length) {
    return EVERYTHING;
  }
  return pipe(
    changed,
    Arr.map(({ name }) => name),
    Arr.join(LIST_SEPARATOR),
  );
};

const summaryOf = ({ before, changed, invocation }: Plan): string => {
  const since = `since \`${Arr.join(invocation.command, ARGUMENT_SEPARATOR)}\` last passed`;
  if (!Arr.isReadonlyArrayNonEmpty(changed)) {
    return `nothing changed ${since}`;
  }
  const count = `${String(changed.length)} of ${String(before.units.length)}`;
  return `${count} changed ${since}: ${namesOf(before.units, changed)}`;
};

const exitCodeOf = Effect.fn(function* exitCodeOf(
  root: string,
  [command, ...args]: readonly [string, ...string[]],
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const code = yield* spawner.exitCode(
    ChildProcess.make(command, args, {
      cwd: root,
      extendEnv: true,
      stdin: "ignore",
      stdout: "inherit",
      stderr: "inherit",
    }),
  );
  return Number(code);
});

const movedBetween = (before: Keys, after: Keys): readonly string[] =>
  pipe(
    Arr.dedupe([...Rec.keys(before), ...Rec.keys(after)]),
    Arr.filter((name) => !Equal.equals(Rec.get(before, name), Rec.get(after, name))),
  );

export const recordPassed = Effect.fn(function* recordPassed(
  { root, invocation, before }: Plan,
  passed: readonly Unit[],
) {
  const records = yield* recordsOf(root, invocation.command);
  const current = pipe(before.units, Arr.map(keyOf));
  const kept = pipe(
    records.passed,
    Arr.filter((key) => Arr.contains(current, key)),
  );
  const added = pipe(
    passed,
    Arr.filter(({ name }) => Arr.contains(before.installed, name)),
    Arr.map(keyOf),
  );
  yield* keepOnly(records, Arr.dedupe([...kept, ...added]));
});

const ranPlan = Effect.fn(function* ranPlan(plan: Plan) {
  const { root, invocation, before, changed } = plan;
  const code = yield* exitCodeOf(root, [...invocation.command, ...pathsOf(before.units, changed)]);
  if (code !== SUCCESS) {
    return { code, moved: [] } satisfies Outcome;
  }
  const stamps = yield* stampsOf(root, invocation.runtime);
  const moved = movedBetween(before.stamps, stamps);
  const passed = pipe(
    changed,
    Arr.filter(({ name }) => !Arr.contains(moved, name)),
  );
  yield* recordPassed(plan, passed);
  return { code, moved } satisfies Outcome;
});

const reportUnrecorded = Effect.fn(function* reportUnrecorded({ before, changed }: Plan) {
  const unrecorded = pipe(
    changed,
    Arr.map(({ name }) => name),
    Arr.difference(before.installed),
  );
  if (Arr.isReadonlyArrayNonEmpty(unrecorded)) {
    yield* report(
      `a pass of ${Arr.join(unrecorded, LIST_SEPARATOR)} is not recorded, because the installed packages do not match. Run \`vp install\``,
    );
  }
});

const ranChanged = Effect.fn(function* ranChanged(
  root: string,
  invocation: Invocation,
  before: Snapshot,
) {
  const records = yield* recordsOf(root, invocation.command);
  const changed = pipe(
    before.units,
    Arr.filter(({ key }) => !Arr.contains(records.passed, key)),
  );
  const plan: Plan = { root, invocation, before, changed };
  yield* report(summaryOf(plan));
  yield* reportUnrecorded(plan);
  const outcome = yield* Arr.match(changed, {
    onEmpty: () => Effect.succeed(NOTHING_RAN),
    onNonEmpty: () => ranPlan(plan),
  });
  return { plan: Option.some(plan), ...outcome } satisfies Attempt;
});

const ranEverything = Effect.fn(function* ranEverything(
  root: string,
  { command }: Invocation,
  reason: string,
) {
  yield* report(`${reason}, so everything runs and nothing is recorded`);
  const code = yield* exitCodeOf(root, command);
  const attempt: Attempt = { ...NOTHING_RAN, plan: Option.none(), code };
  return attempt;
});

/** @internal */
export const attempted = (
  root: string,
  invocation: Invocation,
): Effect.Effect<
  Attempt,
  Effect.Error<ReturnType<typeof ranChanged>>,
  Effect.Services<ReturnType<typeof ranChanged>>
> =>
  snapshotOf(root, invocation.runtime).pipe(
    Effect.matchEffect({
      onFailure: (reason) => ranEverything(root, invocation, reason),
      onSuccess: (before) => ranChanged(root, invocation, before),
    }),
  );
