import { Command } from "effect/cli";

import { undecidedUpdates } from "#/features/check-upstream-updates/index.ts";
import type { UndecidedUpdate } from "#/features/check-upstream-updates/index.ts";

import { lookupReport } from "./lookup-report.ts";

const VERDICTS: Readonly<Record<UndecidedUpdate["outcome"], string>> = {
  undecided:
    "has changes nobody decided on. Read them, then set reviewed, verdict and reason of the record.",
  unchecked: "could not be checked. Check it by hand or rerun where the lookup is reachable.",
};

const describeRow = (row: UndecidedUpdate): string =>
  `${row.file}:${String(row.line)} upstream ${row.upstream} after ${row.reviewed}: ${row.detail}. It ${VERDICTS[row.outcome]}`;

/** @internal */
export const upstreamCommand = Command.make("upstream", {}, () =>
  lookupReport({
    rows: undecidedUpdates,
    describe: describeRow,
  }),
).pipe(
  Command.withDescription(
    "Reports an upstream of a reimplementation that released since its verdict",
  ),
);
