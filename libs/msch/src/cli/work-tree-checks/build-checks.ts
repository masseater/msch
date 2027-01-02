import { checkCrateTags } from "@r_masseater/msch-checks/check-crate-tags";
import { checkPluginDependencies } from "@r_masseater/msch-checks/check-plugin-dependencies";
import {
  checkRustAttributes,
  checkRustSettings,
} from "@r_masseater/msch-checks/check-rust-settings";
import { checkTypescriptGeneration } from "@r_masseater/msch-checks/check-typescript-generation";
import { checkWorkerBundles } from "@r_masseater/msch-checks/check-worker-bundles";
import { checkTrackedText } from "@r_masseater/msch-checks/tracked-text";
import { Array as Arr, Effect } from "effect";

import { RENOVATE_PRESET_SETTINGS } from "./config-self/index.ts";
import { checkRootConfig } from "./root-config.ts";

/** @internal */
export const checkBuilds = Effect.fn(function* checkBuilds(root: string) {
  const found = yield* Effect.all(
    [
      checkTypescriptGeneration(root),
      checkWorkerBundles(root),
      checkPluginDependencies(root),
      checkRootConfig(root),
      checkRustSettings(root),
      checkRustAttributes(root),
      checkCrateTags(root),
      checkTrackedText(root, RENOVATE_PRESET_SETTINGS),
    ],
    {
      concurrency: "unbounded",
    },
  );
  return Arr.flatten(found);
});
