import { Effect } from "effect";

import { upstreamRecords } from "./upstream-record.ts";

/**
 * Reports the malformed upstream records in a repository without looking up any releases.
 * @internal
 */
export const checkUpstreamRecords = Effect.fn("checkUpstreamRecords")(
  function* checkUpstreamRecords(root: string) {
    const { problems } = yield* upstreamRecords(root);
    return problems;
  },
);
