import { Array as Arr, Effect } from "effect";

import { checkSurfaceCallers } from "#/features/check-surface-callers/index.ts";
import { checkUnusedWorkspaces } from "#/features/check-unused-workspaces/index.ts";

/** @internal */
export const checkUsage = Effect.fn("checkUsage")(function* checkUsage(root: string) {
  const found = yield* Effect.all([checkUnusedWorkspaces(root), checkSurfaceCallers(root)], {
    concurrency: "unbounded",
  });
  return Arr.flatten(found);
});
