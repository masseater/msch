import { keepOnly } from "@r_masseater/repo-kit/pass-records";
import type { Records } from "@r_masseater/repo-kit/pass-records";
import { Array as Arr, Effect, Option, Stdio, Stream, pipe } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { batchesOf } from "./batches.ts";
import type { Invocation } from "./invocation.ts";
import { recordsOf } from "./records.ts";
import { unitsOf } from "./units.ts";
import type { Unit } from "./units.ts";

/**
 * Exit code of a command that passed.
 * @hime5 msch.run-changed.success-code
 */
const SUCCESS = 0;

/**
 * Separator between the names of changed units in the report.
 * @hime5 msch.run-changed.list-separator
 */
const LIST_SEPARATOR = ", ";

/**
 * Separator between a command's arguments when quoting it in the report.
 * @hime5 msch.run-changed.argument-separator
 */
const ARGUMENT_SEPARATOR = " ";

/**
 * Word reported instead of a list when every unit changed.
 * @hime5 msch.run-changed.everything
 */
const EVERYTHING = "everything";

/**
 * Batch count up to which the run is not announced as split into batches.
 * @hime5 msch.run-changed.single-batch
 */
const SINGLE_BATCH = 1;

/** Writes a progress line prefixed with the command name to standard error. */
const report = Effect.fn("report")(function* report(text: string) {
  const stdio = yield* Stdio.Stdio;
  yield* Stream.make(`msch changed: ${text}\n`).pipe(Stream.run(stdio.stderr()), Effect.orDie);
});

/**
 * Gives the paths to pass the command for the changed units, or none when everything changed so it
 * runs on the whole repository.
 */
const pathsOf = (units: readonly Unit[], changed: readonly Unit[]): readonly string[] => {
  if (changed.length === units.length) {
    return [];
  }
  return pipe(
    changed,
    Arr.flatMap(({ paths }) => paths),
  );
};

/** Names the changed units for the report, or says everything changed. */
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

/** Runs a command in the repository with inherited output and returns its exit code. */
const exitCodeOf = Effect.fn("exitCodeOf")(function* exitCodeOf(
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

/**
 * What a changed run executes: the repository, the command and the units that changed among all of
 * them.
 */
interface Plan {
  readonly root: string;
  readonly command: readonly [string, ...string[]];
  readonly units: readonly Unit[];
  readonly changed: readonly Unit[];
}

/** Gives the record key of a unit. */
const keyOf = ({ key }: Unit): string => key;

/**
 * Computes the passed keys to keep after a batch passes, dropping keys of units that no longer
 * exist.
 */
const keysAfter = (plan: Plan, records: Records, batch: readonly Unit[]): readonly string[] => {
  const current = pipe(plan.units, Arr.map(keyOf));
  const kept = pipe(
    records.passed,
    Arr.filter((key) => Arr.contains(current, key)),
  );
  return Arr.dedupe([...kept, ...pipe(batch, Arr.map(keyOf))]);
};

/** Runs the command on one batch and records its units as passed when it succeeds. */
const ranBatch = Effect.fn("ranBatch")(function* ranBatch(plan: Plan, batch: readonly Unit[]) {
  const code = yield* exitCodeOf(plan.root, [...plan.command, ...pathsOf(plan.units, batch)]);
  const records = yield* recordsOf(plan.root, plan.command);
  const keys = keysAfter(plan, records, batch);
  yield* Effect.when(keepOnly(records, keys), Effect.succeed(code === SUCCESS));
  return code;
});

/**
 * Runs the command over the changed units batch by batch and returns the first failing exit code,
 * or success.
 */
const ran = Effect.fn("ran")(function* ran(plan: Plan, batchSources: number) {
  const batches = batchesOf(plan.changed, batchSources);
  yield* Effect.when(
    report(`${String(batches.length)} batches of at most ${String(batchSources)} source files`),
    Effect.succeed(batches.length > SINGLE_BATCH),
  );
  const codes = yield* Effect.forEach(batches, (batch) => ranBatch(plan, batch), {
    concurrency: 1,
  });
  return pipe(
    codes,
    Arr.findFirst((code) => code !== SUCCESS),
    Option.getOrElse(() => SUCCESS),
  );
});

/**
 * Runs a command only on the units that changed since it last passed, so repeated checks skip work
 * already verified.
 * @internal
 */
export const runChanged = Effect.fn("runChanged")(function* runChanged(
  root: string,
  { command, batchSources }: Invocation,
) {
  const units = yield* unitsOf(root);
  const records = yield* recordsOf(root, command);
  const changed = pipe(
    units,
    Arr.filter(({ key }) => !Arr.contains(records.passed, key)),
  );
  const since = `since \`${Arr.join(command, ARGUMENT_SEPARATOR)}\` last passed`;
  if (!Arr.isReadonlyArrayNonEmpty(changed)) {
    yield* report(`nothing changed ${since}`);
    return SUCCESS;
  }
  yield* report(
    `${String(changed.length)} of ${String(units.length)} changed ${since}: ${namesOf(units, changed)}`,
  );
  return yield* ran({ root, command, units, changed }, batchSources);
});
