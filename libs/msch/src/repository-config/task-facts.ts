import { Effect } from "effect";

import { unitPathsOf } from "#/run-changed/index.ts";

import { derivedWorkflows } from "./derived-workflows.ts";
import { packageUnitsOf } from "./package-units/index.ts";
import { plannedManifests } from "./workspace-manifests/index.ts";

const collectUnits = Effect.fn(function* collectUnits(root: string) {
  const units = yield* unitPathsOf(root);
  return { units, ...(yield* packageUnitsOf(root, units)) };
});

/** @internal */
export const collectTaskFacts = Effect.fn(function* collectTaskFacts(root: string) {
  const [units, workflows, manifests] = yield* Effect.all(
    [collectUnits(root), derivedWorkflows(root), plannedManifests(root)],
    { concurrency: "unbounded" },
  );
  return { ...units, ...workflows, manifests };
});
