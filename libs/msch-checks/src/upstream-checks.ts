import { Array as Arr, Effect } from "effect";

import { checkPatches } from "./check-patches/index.ts";
import { checkUnmetPeers } from "./check-unmet-peers/index.ts";
import { checkScatteredDeviations, checkUpstreamExits } from "./check-upstream-exits/index.ts";
import { checkUpstreamRecords } from "./check-upstream-updates/index.ts";

/** @internal */
export const checkUpstream = Effect.fn(function* checkUpstream(root: string) {
  const found = yield* Effect.all(
    [
      checkUpstreamExits(root),
      checkScatteredDeviations(root),
      checkUpstreamRecords(root),
      checkUnmetPeers(root),
      checkPatches(root),
    ],
    { concurrency: "unbounded" },
  );
  return Arr.flatten(found);
});
