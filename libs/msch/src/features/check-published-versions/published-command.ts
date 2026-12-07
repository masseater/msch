import { Command } from "effect/cli";

import { lookupReport } from "#/shared/lib/lookup-report.ts";

import { missingVersions } from "./model/published-dependencies.ts";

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
