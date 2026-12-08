import { Array as Arr, Effect } from "effect";

import { checkComments } from "#/ban-comments/index.ts";
import { checkDocker, checkPython } from "#/ban-tools/index.ts";
import { checkCatalogEntries } from "#/check-catalog-entries/index.ts";
import {
  checkGitSubpath,
  checkPackageRegistry,
  checkRemovedPeers,
} from "#/check-overrides/index.ts";
import { checkPublishedSkills, checkSkillEntry, checkSkillFiles } from "#/check-skills/index.ts";
import {
  checkDowngrades,
  checkPackageVersions,
  checkRenovateSettings,
} from "#/check-version-downgrades/index.ts";
import {
  checkAppliedPackages,
  checkReplacedTools,
  checkUnneededFiles,
} from "#/find-unneeded-files/index.ts";

import { checkDocuments } from "./document-checks.ts";
import { checkManifests } from "./manifest-checks.ts";

/** @internal */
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
