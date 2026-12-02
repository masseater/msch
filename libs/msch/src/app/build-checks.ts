import { Array as Arr, Effect } from "effect";

import { checkMigrationOrder } from "#/features/check-migration-order/index.ts";
import { checkModVendor } from "#/features/check-mod-vendor/index.ts";
import { checkPluginDependencies } from "#/features/check-plugin-dependencies/index.ts";
import { checkTreeShaking } from "#/features/check-tree-shaking/index.ts";
import { checkTypescriptGeneration } from "#/features/check-typescript-generation/index.ts";
import { checkWorkerBundles } from "#/features/check-worker-bundles/index.ts";

import { checkDisabledRules } from "./disabled-rules.ts";

/** @internal */
export const checkBuilds = Effect.fn("checkBuilds")(function* checkBuilds(root: string) {
  const found = yield* Effect.all(
    [
      checkTypescriptGeneration(root),
      checkWorkerBundles(root),
      checkTreeShaking(root),
      checkMigrationOrder(root),
      checkPluginDependencies(root),
      checkModVendor(root),
      checkDisabledRules(root),
    ],
    {
      concurrency: "unbounded",
    },
  );
  return Arr.flatten(found);
});
