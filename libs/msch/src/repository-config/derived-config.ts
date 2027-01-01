import { collectWorkspaceSettings } from "@r_masseater/msch-checks/build-workspace-settings";
import { Effect } from "effect";
import type { UserConfig } from "vite-plus";

import { packageUnitsOf } from "#/package-units/index.ts";
import { unitPathsOf } from "#/run-changed/index.ts";
import { plannedManifests } from "#/workspace-manifests/index.ts";

import { derivedCargo } from "./derived-cargo.ts";
import { derivedWorkflows } from "./derived-workflows.ts";
import { assembledFrom } from "./repository-config.ts";
import { withRemoteCache } from "./shared-cache.ts";

/** @internal */
export const derivedConfig = Effect.fn(function* derivedConfig(root: string, given: UserConfig) {
  const [workspace, cargo, prepared, units, workflows, manifests] = yield* Effect.all(
    [
      collectWorkspaceSettings({ root }),
      derivedCargo(root),
      withRemoteCache(root, given),
      unitPathsOf(root),
      derivedWorkflows(root),
      plannedManifests(root),
    ],
    { concurrency: "unbounded" },
  );
  const { compat, treeShaking } = yield* packageUnitsOf(root, units);
  const { config, recorded } = assembledFrom({
    given: prepared,
    workspace,
    cargo,
    units,
    compat,
    treeShaking,
    manifests,
    ...workflows,
  });
  yield* recorded;
  return config;
});
