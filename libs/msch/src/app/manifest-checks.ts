import { Array as Arr, Effect } from "effect";

import { checkEffectDiagnostics } from "#/features/check-effect-diagnostics/index.ts";
import { checkExactVersions } from "#/features/check-exact-versions/index.ts";
import { checkPackSettings } from "#/features/check-pack-settings/index.ts";
import { checkPublishedManifests } from "#/features/check-published-manifest/index.ts";
import { checkNodeVersion } from "#/features/check-runtime-version/index.ts";
import { checkWorkspaceDescriptions } from "#/features/check-workspace-descriptions/index.ts";

import { checkPlugins } from "./plugin-checks.ts";
import { checkUpstream } from "./upstream-checks.ts";
import { checkUsage } from "./usage-checks.ts";

/**
 * Runs the checks on package manifests and workspace settings, such as Node version, published
 * fields, exact versions, upstream records and plugins, and merges their problems.
 * @internal
 */
export const checkManifests = Effect.fn("checkManifests")(function* checkManifests(root: string) {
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
