import { Array as Arr, Effect } from "effect";

import { checkMigrationOrder } from "#/check-migration-order/index.ts";
import { checkDowngrades, checkPackageVersions } from "#/check-version-downgrades/index.ts";

/** @internal */
export const checkHistory = Effect.fn(function* checkHistory(root: string) {
  const found = yield* Effect.all(
    [checkDowngrades(root), checkPackageVersions(root), checkMigrationOrder(root)],
    { concurrency: "unbounded" },
  );
  return Arr.flatten(found);
});
