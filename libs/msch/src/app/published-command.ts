import { Schema } from "effect";
import { Command } from "effect/cli";

import { missingVersions } from "#/features/check-published-versions/index.ts";

import { jsonFlag } from "./json-flag.ts";
import { lookupReport } from "./lookup-report.ts";

const Row = Schema.Struct({
  file: Schema.String,
  line: Schema.Finite,
  dependency: Schema.String,
  reason: Schema.String,
});

type RowType = typeof Row.Type;

const describeRow = (row: RowType): string =>
  `${row.file}:${String(row.line)} ${row.dependency} ${row.reason}`;

/** @internal */
export const publishedCommand = Command.make("published", { json: jsonFlag }, ({ json }) =>
  lookupReport({
    row: Row,
    rows: missingVersions,
    describe: describeRow,
  })(json),
).pipe(Command.withDescription("Reports a dependency range that no version on npm satisfies"));
