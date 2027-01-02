import { Array as Arr, Effect } from "effect";

import { checkHiddenVerify } from "./hidden-verify.ts";
import { checkMissingTestTask } from "./missing-test-task.ts";
import { checkSharedUncachedTasks } from "./shared-uncached-tasks.ts";
import { checkTestedVerify } from "./tested-verify.ts";
import { checkUnlockedTasks } from "./unlocked-tasks.ts";

/** @internal */
export const checkTasks = Effect.fn(function* checkTasks(root: string) {
  const found = yield* Effect.all(
    [
      checkHiddenVerify(root),
      checkMissingTestTask(root),
      checkSharedUncachedTasks(root),
      checkTestedVerify(root),
      checkUnlockedTasks(root),
    ],
    { concurrency: "unbounded" },
  );
  return Arr.flatten(found);
});
