import { failWhenAny } from "@r_masseater/msch-workspace/output";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Console, Effect, FileSystem, Option, pipe } from "effect";

import { snapshotEnv } from "#/define-config/index.ts";

import { idsIn } from "./load-scheduler.ts";
import { numbersText } from "./verify-json.ts";
import { mergedPeaks } from "./verify-memory.ts";
import { scheduled } from "./verify-run.ts";
import type { Outcome } from "./verify-run.ts";
import { peaksFile, reported, savedPeaks, scopeFor } from "./verify-scope.ts";
import type { Launch, VerifyInput } from "./verify-scope.ts";

/** @hime5 msch.verify.vacant */
const VACANT = 0;

const peaksLoaded = Effect.fn(function* peaksLoaded() {
  const file = yield* peaksFile();
  const peaks = yield* savedPeaks(file);
  return { file, peaks };
});

const notRunIn = ({ board }: Outcome): readonly string[] => [
  ...idsIn(board, "skipped"),
  ...idsIn(board, "waiting"),
];

const concluded = Effect.fn(function* concluded(outcome: Outcome) {
  const failed = idsIn(outcome.board, "failed");
  const notRun = notRunIn(outcome);
  if (failed.length > VACANT) {
    yield* Console.error(`msch verify: failed ${pipe(failed, Arr.join(", "))}`);
  }
  if (notRun.length > VACANT) {
    yield* Console.error(
      `msch verify: not run because a task they depend on failed: ${pipe(notRun, Arr.join(", "))}`,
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
  const scope = yield* scopeFor(input, launch);
  const stored = yield* peaksLoaded();
  const outcome = yield* scheduled({ ...scope, peaks: stored.peaks, env: launch.env });
  yield* Option.match(input.report, {
    onNone: () => Effect.void,
    onSome: (file) =>
      reported({ file, scope, launch, verifyTask: input.task, notRun: notRunIn(outcome) }),
  });
  yield* files.writeFile(stored.file, numbersText(mergedPeaks(stored.peaks, outcome.observed)));
  yield* concluded(outcome);
}, Effect.scoped);
