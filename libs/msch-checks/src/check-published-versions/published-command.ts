import { lookupReport } from "@r_masseater/msch-workspace/lookup-report";
import { Effect } from "effect";
import { Command, Flag } from "effect/cli";

import type { MissingVersion, Reach } from "./published-dependencies.ts";

const reachOf = (landed: boolean): Reach => {
  if (landed) {
    return "landed";
  }
  return "change";
};

const missingIn = Effect.fn(function* missingIn(root: string, reach: Reach) {
  const { missingVersions } = yield* Effect.promise(() => import("./published-dependencies.ts"));
  return yield* missingVersions(root, reach);
});

const describeRow = (row: MissingVersion): string =>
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
