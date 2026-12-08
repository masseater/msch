import { Array as Arr, Effect } from "effect";

import { checkComments } from "#/features/ban-comments/index.ts";
import { checkDocker, checkPython } from "#/features/ban-tools/index.ts";
import { checkCatalogEntries } from "#/features/check-catalog-entries/index.ts";
import {
  checkGitSubpath,
  checkPackageRegistry,
  checkRemovedPeers,
} from "#/features/check-overrides/index.ts";
import {
  checkPublishedSkills,
  checkSkillEntry,
  checkSkillFiles,
} from "#/features/check-skills/index.ts";
import {
  checkDowngrades,
  checkPackageVersions,
  checkRenovateSettings,
} from "#/features/check-version-downgrades/index.ts";
import {
  checkAppliedPackages,
  checkReplacedTools,
  checkUnneededFiles,
} from "#/features/find-unneeded-files/index.ts";

import { checkDocuments } from "./document-checks.ts";
import { checkManifests } from "./manifest-checks.ts";

/**
 * Runs the checks that read the repository's committed text files, such as documents, manifests,
 * skills, comments and version settings, and merges their problems.
 * @internal
 */
export const checkTrackedText = Effect.fn("checkTrackedText")(function* checkTrackedText(
  root: string,
) {
  const found = yield* Effect.all(
    [
      checkDocuments(root),
      checkPython(root),
      checkDocker(root),
      checkUnneededFiles(root),
      checkReplacedTools(root),
      checkManifests(root),
      checkSkillFiles(root),
      checkSkillEntry(root),
      checkPublishedSkills(root),
      checkComments(root),
      checkAppliedPackages(root),
      checkGitSubpath(root),
      checkDowngrades(root),
      checkPackageVersions(root),
      checkRenovateSettings(root),
      checkCatalogEntries(root),
      checkPackageRegistry(root),
      checkRemovedPeers(root),
    ],
    { concurrency: "unbounded" },
  );
  return Arr.flatten(found);
});
