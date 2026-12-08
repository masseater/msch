import { Command } from "effect/cli";

import { lookupReport } from "#/shared/lib/lookup-report.ts";

import { undecidedUpdates } from "./model/undecided-updates.ts";
import type { UndecidedUpdate } from "./model/undecided-updates.ts";

/**
 * What the report tells the reader to do for an upstream release nobody decided on and for one that
 * could not be checked.
 * @hime5 msch.upstream-command.verdicts
 */
const VERDICTS: Readonly<Record<UndecidedUpdate["outcome"], string>> = {
  undecided:
    "has changes nobody decided on. Read them, then set reviewed, verdict and reason of the record.",
  unchecked: "could not be checked. Check it by hand or rerun where the lookup is reachable.",
};

/** Writes one report line naming the record, the upstream and what to do about its new release. */
const describeRow = (row: UndecidedUpdate): string =>
  `${row.file}:${String(row.line)} upstream ${row.upstream} after ${row.reviewed}: ${row.detail}. It ${VERDICTS[row.outcome]}`;

/**
 * CLI subcommand that lists upstreams of reimplementations that released since their recorded
 * verdict.
 * @internal
 * @hime5 msch.upstream-command.command
 */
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
