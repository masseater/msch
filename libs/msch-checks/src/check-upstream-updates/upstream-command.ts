import { lookupReport } from "@r_masseater/msch-workspace/lookup-report";
import { Effect } from "effect";
import { Command } from "effect/cli";

import type { UndecidedUpdate } from "./undecided-updates.ts";

/** @hime5 msch.upstream-command.verdicts */
const VERDICTS: Readonly<Record<UndecidedUpdate["outcome"], string>> = {
  undecided:
    "has changes nobody decided on. Read them, then set reviewed, verdict and reason of the record.",
  unchecked: "could not be checked. Check it by hand or rerun where the lookup is reachable.",
};

const undecidedIn = Effect.fn(function* undecidedIn(root: string) {
  const { undecidedUpdates } = yield* Effect.promise(() => import("./undecided-updates.ts"));
  return yield* undecidedUpdates(root);
});

const describeRow = (row: UndecidedUpdate): string =>
  `${row.file}:${String(row.line)} upstream ${row.upstream} after ${row.reviewed}: ${row.detail}. It ${VERDICTS[row.outcome]}`;

/**
 * @hime5 msch.upstream-command.command
 * @internal
 */
export const upstreamCommand = Command.make("upstream", {}, () =>
  lookupReport({
    rows: undecidedIn,
    describe: describeRow,
  }),
).pipe(
  Command.withDescription(
    "Reports an upstream of a reimplementation that released since its verdict",
  ),
);
