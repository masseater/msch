import { Effect } from "effect";

import { upstreamRecords } from "./upstream-record.ts";

/** @internal */
export const checkUpstreamRecords = Effect.fn("checkUpstreamRecords")(
  function* checkUpstreamRecords(root: string) {
    const { problems } = yield* upstreamRecords(root);
    return problems;
  },
);
