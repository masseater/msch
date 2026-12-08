import { contentKey, keepOnly, recordsIn } from "@r_masseater/repo-kit/pass-records";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { implementationFingerprint } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";

import { MSCH_CACHE } from "#/shared/lib/cache-directory.ts";

/**
 * Path inside the msch cache where passing override checks are recorded.
 * @hime5 msch.override-records.records-path
 */
const RECORDS = [...MSCH_CACHE, "overrides"] as const;

/**
 * Result returned when the same inputs already passed, skipping the check.
 * @hime5 msch.override-records.no-problems
 */
const NO_PROBLEMS: readonly Problem[] = [];

/**
 * Content key of the check implementation and its input files, which changes whenever either does.
 */
const keyOf = Effect.fn("keyOf")(function* keyOf(root: string, inputs: readonly string[]) {
  const files = yield* RepositoryFiles;
  const implementation = yield* implementationFingerprint(import.meta.dirname);
  return yield* contentKey(
    [implementation],
    pipe(
      inputs,
      Arr.map((file) => [file, files.join(root, file)] as const),
    ),
  );
});

/**
 * Runs a check only when its inputs and implementation changed since it last passed, recording the
 * pass when it finds nothing.
 */
export const unlessPassed = Effect.fn("unlessPassed")(function* unlessPassed<Failure, Services>(
  root: string,
  inputs: readonly string[],
  check: Effect.Effect<readonly Problem[], Failure, Services>,
) {
  const files = yield* RepositoryFiles;
  const key = yield* keyOf(root, inputs);
  const records = yield* recordsIn(files.join(root, ...RECORDS));
  if (Arr.contains(records.passed, key)) {
    yield* Effect.annotateCurrentSpan({ "msch.overrides.recorded": true });
    return NO_PROBLEMS;
  }
  const problems = yield* check;
  if (Arr.isReadonlyArrayEmpty(problems)) {
    yield* keepOnly(records, [key]);
  }
  return problems;
});
