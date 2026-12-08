import { Command, Flag } from "effect/cli";

import { lookupReport } from "#/shared/lib/lookup-report.ts";

import { missingVersions } from "./model/published-dependencies.ts";
import type { Reach } from "./model/published-dependencies.ts";

/** One dependency range that no npm version satisfies, with where it is declared and why. */
interface RowType {
  readonly file: string;
  readonly line: number;
  readonly dependency: string;
  readonly reason: string;
}

/**
 * Chooses whether to look at sibling versions already on the base branch or those the change
 * introduces.
 */
const reachOf = (landed: boolean): Reach => {
  if (landed) {
    return "landed";
  }
  return "change";
};

/** Formats a missing version as a line of the report. */
const describeRow = (row: RowType): string =>
  `${row.file}:${String(row.line)} ${row.dependency} ${row.reason}`;

/**
 * CLI subcommand that reports dependency ranges no version on npm satisfies, optionally limited to
 * versions that already reached the base.
 * @internal
 * @hime5 msch.published-command.command
 */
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
