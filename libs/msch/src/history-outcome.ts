import { withSharedListings } from "@r_masseater/repo-kit/shared-listings";
import { Effect } from "effect";

import { foundOutcome } from "./found-outcome.ts";
import { checkHistory } from "./history-checks.ts";

/** @internal */
export const historyOutcome = Effect.fn(function* historyOutcome(root: string) {
  const found = yield* withSharedListings(checkHistory(root));
  return yield* foundOutcome(root, found);
});
