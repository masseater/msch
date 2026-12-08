import { Array as Arr, Effect } from "effect";

import { checkHiddenVerify } from "./hidden-verify.ts";
import { checkSharedUncachedTasks } from "./shared-uncached-tasks.ts";
import { checkTestedVerify } from "./tested-verify.ts";
import { checkUnlockedTasks } from "./unlocked-tasks.ts";

/**
 * Runs every check on the vp tasks of a repository and gathers their findings.
 * @internal
 */
export const checkTasks = Effect.fn("checkTasks")(function* checkTasks(root: string) {
  const found = yield* Effect.all(
    [
      checkHiddenVerify(root),
      checkSharedUncachedTasks(root),
      checkTestedVerify(root),
      checkUnlockedTasks(root),
    ],
    { concurrency: "unbounded" },
  );
  return Arr.flatten(found);
});
