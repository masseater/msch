import { Array as Arr, Effect } from "effect";

import { checkMigrationOrder } from "#/check-migration-order/index.ts";
import { checkPluginDependencies } from "#/check-plugin-dependencies/index.ts";
import { checkTypescriptGeneration } from "#/check-typescript-generation/index.ts";
import { checkWorkerBundles } from "#/check-worker-bundles/index.ts";

import { checkDisabledRules } from "./disabled-rules.ts";

/** @internal */
export const checkBuilds = Effect.fn("checkBuilds")(function* checkBuilds(root: string) {
  const found = yield* Effect.all(
    [
      checkTypescriptGeneration(root),
      checkWorkerBundles(root),
      checkMigrationOrder(root),
      checkPluginDependencies(root),
      checkDisabledRules(root),
    ],
    {
      concurrency: "unbounded",
    },
  );
  return Arr.flatten(found);
});
