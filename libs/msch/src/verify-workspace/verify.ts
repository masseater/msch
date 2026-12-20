import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Console, Effect, FileSystem, Option, pipe } from "effect";

import { failWhenAny } from "#/output.ts";
import { snapshotEnv } from "#/run-snapshot.ts";

import { idsIn } from "./load-scheduler.ts";
import { numbersText } from "./verify-json.ts";
import { mergedPeaks } from "./verify-memory.ts";
import { scheduled } from "./verify-run.ts";
import type { Outcome } from "./verify-run.ts";
import {
  durationsFrom,
  peaksFile,
  planFor,
  reported,
  savedPeaks,
  scopeOf,
} from "./verify-scope.ts";
import type { Scope, VerifyInput } from "./verify-scope.ts";

/** @hime5 msch.verify.none */
const NONE = 0;

/** @hime5 msch.verify.one */
const ONE = 1;

/** @hime5 msch.verify.launch */
interface Launch {
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
}

const peaksLoaded = Effect.fn(function* peaksLoaded() {
  const file = yield* peaksFile();
  const peaks = yield* savedPeaks(file);
  return { file, peaks };
});

const reportedShard = Effect.fn(function* reportedShard(
  input: VerifyInput,
  scope: Scope,
  launch: Launch,
) {
  const target = Option.all({ file: input.report, index: input.shard });
  if (input.shards <= ONE || Option.isNone(target)) {
    return;
  }
  yield* reported({
    file: target.value.file,
    index: target.value.index,
    assignment: scope.assignment,
    verifyTask: input.task,
    ...launch,
  });
});

const concluded = Effect.fn(function* concluded(outcome: Outcome) {
  const failed = idsIn(outcome.board, "failed");
  const notRun = [...idsIn(outcome.board, "skipped"), ...idsIn(outcome.board, "waiting")];
  if (failed.length > NONE) {
    yield* Console.error(`msch verify: failed ${pipe(failed, (ids) => ids.join(", "))}`);
  }
  if (notRun.length > NONE) {
    yield* Console.error(
      `msch verify: not run because a task they depend on failed: ${pipe(notRun, (ids) => ids.join(", "))}`,
    );
  }
  yield* failWhenAny(failed.length + notRun.length);
});

const launchOf = Effect.fn(function* launchOf() {
  const files = yield* RepositoryFiles;
  const fileSystem = yield* FileSystem.FileSystem;
  const snapshot = yield* fileSystem.makeTempDirectoryScoped({ prefix: "msch-run-" });
  const launch: Launch = { cwd: files.resolve("."), env: snapshotEnv(snapshot) };
  return launch;
});

/** @internal */
export const verify = Effect.fn(function* verify(input: VerifyInput) {
  const files = yield* RepositoryFiles;
  const launch = yield* launchOf();
  const plan = yield* planFor(input.task, launch.cwd, launch.env);
  const durations = yield* durationsFrom(input.durations, plan);
  const stored = yield* peaksLoaded();
  const scope = scopeOf({ input, plan, durations });
  const outcome = yield* scheduled({
    plan,
    durations,
    tasks: scope.tasks,
    peaks: stored.peaks,
    env: launch.env,
  });
  yield* files.writeFile(stored.file, numbersText(mergedPeaks(stored.peaks, outcome.observed)));
  yield* reportedShard(input, scope, launch);
  yield* concluded(outcome);
}, Effect.scoped);
