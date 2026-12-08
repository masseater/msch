import { Command, Flag } from "effect/cli";

import { lookupReport } from "#/shared/lib/lookup-report.ts";

import { missingVersions } from "./model/published-dependencies.ts";
import type { Reach } from "./model/published-dependencies.ts";

interface RowType {
  readonly file: string;
  readonly line: number;
  readonly dependency: string;
  readonly reason: string;
}

const reachOf = (landed: boolean): Reach => {
  if (landed) {
    return "landed";
  }
  return "change";
};

const describeRow = (row: RowType): string =>
  `${row.file}:${String(row.line)} ${row.dependency} ${row.reason}`;

/** @hime5 msch.published-command.command CLI subcommand that reports dependency ranges no version on npm satisfies, optionally limited to versions that already reached the base. @internal */
export const publishedCommand = Command.make(
  "published",
  {
    landed: Flag.Boolean("landed").pipe(
      Flag.withDescription(
        "Reports instead the sibling versions that reached the base and are still not on npm",
      ),
      Flag.withDefault(false),
    ),
  },
  ({ landed }) =>
    lookupReport({
      rows: (root) => missingVersions(root, reachOf(landed)),
      describe: describeRow,
    }),
).pipe(Command.withDescription("Reports a dependency range that no version on npm satisfies"));
