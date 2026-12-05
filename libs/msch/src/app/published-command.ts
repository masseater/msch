import { Command } from "effect/cli";

import { missingVersions } from "#/features/check-published-versions/index.ts";

import { lookupReport } from "./lookup-report.ts";

interface RowType {
  readonly file: string;
  readonly line: number;
  readonly dependency: string;
  readonly reason: string;
}

const describeRow = (row: RowType): string =>
  `${row.file}:${String(row.line)} ${row.dependency} ${row.reason}`;

/** @internal */
export const publishedCommand = Command.make("published", {}, () =>
  lookupReport({
    rows: missingVersions,
    describe: describeRow,
  }),
).pipe(Command.withDescription("Reports a dependency range that no version on npm satisfies"));
