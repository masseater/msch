import { Array as Arr, Effect } from "effect";

import { checkMigrationOrder } from "#/features/check-migration-order/index.ts";
import { checkPluginDependencies } from "#/features/check-plugin-dependencies/index.ts";
import { checkTreeShaking } from "#/features/check-tree-shaking/index.ts";
import { checkTypescriptGeneration } from "#/features/check-typescript-generation/index.ts";
import { checkWorkerBundles } from "#/features/check-worker-bundles/index.ts";

import { checkDisabledRules } from "./disabled-rules.ts";

/**
 * Runs the checks that concern builds and generated output, such as worker bundles, tree shaking,
 * migration order and disabled lint rules, and merges their problems.
 * @internal
 */
export const checkBuilds = Effect.fn("checkBuilds")(function* checkBuilds(root: string) {
  const found = yield* Effect.all(
    [
      checkTypescriptGeneration(root),
      checkWorkerBundles(root),
      checkTreeShaking(root),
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
