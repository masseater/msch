import { Array as Arr, Effect } from "effect";

import { checkScatteredDeviations, checkUpstreamExits } from "#/check-upstream-exits/index.ts";
import { checkUpstreamRecords } from "#/check-upstream-updates/index.ts";

/** @internal */
export const checkUpstream = Effect.fn("checkUpstream")(function* checkUpstream(root: string) {
  const found = yield* Effect.all(
    [checkUpstreamExits(root), checkScatteredDeviations(root), checkUpstreamRecords(root)],
    { concurrency: "unbounded" },
  );
  return Arr.flatten(found);
});
