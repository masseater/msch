import { Array as Arr, Effect } from "effect";

import { checkPluginDependencies } from "#/check-plugin-dependencies/index.ts";
import { checkRustSettings } from "#/check-rust-settings/index.ts";
import { checkTypescriptGeneration } from "#/check-typescript-generation/index.ts";
import { checkWorkerBundles } from "#/check-worker-bundles/index.ts";

import { checkDisabledRules } from "./disabled-rules.ts";

/** @internal */
export const checkBuilds = Effect.fn(function* checkBuilds(root: string) {
  const found = yield* Effect.all(
    [
      checkTypescriptGeneration(root),
      checkWorkerBundles(root),
      checkPluginDependencies(root),
      checkDisabledRules(root),
      checkRustSettings(root),
    ],
    {
      concurrency: "unbounded",
    },
  );
  return Arr.flatten(found);
});
