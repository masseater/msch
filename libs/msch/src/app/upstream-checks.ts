import { Array as Arr, Effect } from "effect";

import {
  checkScatteredDeviations,
  checkUpstreamExits,
} from "#/features/check-upstream-exits/index.ts";
import { checkUpstreamRecords } from "#/features/check-upstream-updates/index.ts";

/**
 * Runs the checks that keep copied upstream code recorded and its deviations gathered in one place,
 * and merges their problems.
 * @internal
 */
export const checkUpstream = Effect.fn("checkUpstream")(function* checkUpstream(root: string) {
  const found = yield* Effect.all(
    [checkUpstreamExits(root), checkScatteredDeviations(root), checkUpstreamRecords(root)],
    { concurrency: "unbounded" },
  );
  return Arr.flatten(found);
});
