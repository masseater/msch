import { Schema } from "effect";
import { Command } from "effect/cli";

import { undecidedUpdates } from "#/features/check-upstream-updates/index.ts";

import { jsonFlag } from "./json-flag.ts";
import { lookupReport } from "./lookup-report.ts";

const Row = Schema.Struct({
  file: Schema.String,
  line: Schema.Finite,
  upstream: Schema.String,
  reviewed: Schema.String,
  outcome: Schema.Literals(["undecided", "unchecked"]),
  detail: Schema.String,
});

type RowType = typeof Row.Type;

const VERDICTS: Readonly<Record<RowType["outcome"], string>> = {
  undecided:
    "has changes nobody decided on. Read them, then set reviewed, verdict and reason of the record.",
  unchecked: "could not be checked. Check it by hand or rerun where the lookup is reachable.",
};

const describeRow = (row: RowType): string =>
  `${row.file}:${String(row.line)} upstream ${row.upstream} after ${row.reviewed}: ${row.detail}. It ${VERDICTS[row.outcome]}`;

/** @internal */
export const upstreamCommand = Command.make("upstream", { json: jsonFlag }, ({ json }) =>
  lookupReport({
    row: Row,
    rows: undecidedUpdates,
    describe: describeRow,
  })(json),
).pipe(
  Command.withDescription(
    "Reports an upstream of a reimplementation that released since its verdict",
  ),
);
