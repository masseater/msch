import { checkHistory } from "@r_masseater/msch-checks/history-checks";
import { withSharedListings } from "@r_masseater/repo-kit/shared-listings";
import { Effect } from "effect";

import { foundOutcome } from "./found-outcome.ts";

/** @internal */
export const historyOutcome = Effect.fn(function* historyOutcome(root: string) {
  const found = yield* withSharedListings(checkHistory(root));
  return yield* foundOutcome(root, found);
});
