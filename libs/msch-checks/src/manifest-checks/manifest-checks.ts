import { Array as Arr, Effect } from "effect";

import { checkEffectDiagnostics } from "#/check-effect-diagnostics/index.ts";
import { checkExactVersions } from "#/check-exact-versions/index.ts";
import { checkPackSettings } from "#/check-pack-settings/index.ts";
import { checkPublishedManifests } from "#/check-published-manifest/index.ts";
import { checkNodeVersion } from "#/check-runtime-version/index.ts";
import { checkWorkspaceDescriptions } from "#/check-workspace-descriptions/index.ts";
import { checkPlugins } from "#/plugin-checks/index.ts";
import { checkUpstream } from "#/upstream-checks/index.ts";
import { checkUsage } from "#/usage-checks/index.ts";

/** @internal */
export const checkManifests = Effect.fn(function* checkManifests(root: string) {
  const found = yield* Effect.all(
    [
      checkNodeVersion(root),
      checkPublishedManifests(root),
      checkPackSettings(root),
      checkUsage(root),
      checkExactVersions(root),
      checkUpstream(root),
      checkEffectDiagnostics(root),
      checkWorkspaceDescriptions(root),
      checkPlugins(root),
    ],
    { concurrency: "unbounded" },
  );
  return Arr.flatten(found);
});
