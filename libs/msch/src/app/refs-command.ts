import { Schema } from "effect";
import { Command } from "effect/cli";

import { unresolvedReferences } from "#/features/check-references/index.ts";

import { jsonFlag } from "./json-flag.ts";
import { lookupReport } from "./lookup-report.ts";

const Row = Schema.Struct({
  file: Schema.String,
  line: Schema.Finite,
  reference: Schema.String,
  outcome: Schema.Literals(["broken", "unchecked"]),
  reason: Schema.String,
});

type RowType = typeof Row.Type;

const VERDICTS: Readonly<Record<RowType["outcome"], string>> = {
  broken: "is stale:",
  unchecked: "could not be checked:",
};

const describeRow = (row: RowType): string =>
  `${row.file}:${String(row.line)} ${row.reference} ${VERDICTS[row.outcome]} ${row.reason}`;

/** @internal */
export const refsCommand = Command.make("refs", { json: jsonFlag }, ({ json }) =>
  lookupReport({
    row: Row,
    rows: unresolvedReferences,
    describe: describeRow,
  })(json),
).pipe(Command.withDescription("Reports github: and npm: reference links whose target is gone"));
