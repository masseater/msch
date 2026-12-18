import { Effect } from "effect";
import { Command, Flag } from "effect/cli";

import { lookupReport } from "#/lookup-report.ts";

import type { Reach } from "./published-dependencies.ts";

/** @hime5 msch.published-command.row-type */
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

const missingIn = Effect.fn("missingIn")(function* missingIn(root: string, reach: Reach) {
  const { missingVersions } = yield* Effect.promise(() => import("./published-dependencies.ts"));
  return yield* missingVersions(root, reach);
});

const describeRow = (row: RowType): string =>
  `${row.file}:${String(row.line)} ${row.dependency} ${row.reason}`;

/**
 * @hime5 msch.published-command.command
 * @internal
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
      rows: (root) => missingIn(root, reachOf(landed)),
      describe: describeRow,
    }),
).pipe(Command.withDescription("Reports a dependency range that no version on npm satisfies"));
