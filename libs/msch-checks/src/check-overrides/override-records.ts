import { DEVIATION_SECTION } from "@r_masseater/msch-vocabulary";
import { mschCache } from "@r_masseater/msch-workspace/cache-directory";
import { contentKey, keepOnly, recordsIn } from "@r_masseater/repo-kit/pass-records";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { implementationFingerprint } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";

type Problem = Parameters<typeof describeFinding>[0];

/** @hime5 msch.override-records.records-path */
const RECORDS = [...mschCache(), DEVIATION_SECTION.overrides] as const;

/** @hime5 msch.override-records.no-problems */
const NO_PROBLEMS: readonly Problem[] = [];

const keyOf = Effect.fn(function* keyOf(root: string, inputs: readonly string[]) {
  const files = yield* RepositoryFiles;
  const implementation = yield* implementationFingerprint(import.meta.filename);
  return yield* contentKey(
    [implementation],
    pipe(
      inputs,
      Arr.map((file) => [file, files.join(root, file)] as const),
    ),
  );
});

export const unlessPassed = Effect.fn(function* unlessPassed<Failure, Services>(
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
