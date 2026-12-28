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
import { checkRenovateSettings } from "#/check-version-downgrades/index.ts";
import { checkDocuments } from "#/document-checks/index.ts";
import {
  checkAppliedPackages,
  checkReplacedTools,
  checkUnneededFiles,
} from "#/find-unneeded-files/index.ts";
import { checkManifests } from "#/manifest-checks/index.ts";

/** @internal */
export const checkTrackedText = Effect.fn(function* checkTrackedText(
  root: string,
  presetSettings: Readonly<Record<string, unknown>>,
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
      checkRenovateSettings(root, presetSettings),
      checkCatalogEntries(root, presetSettings),
      checkPackageRegistry(root),
      checkRemovedPeers(root),
    ],
    { concurrency: "unbounded" },
  );
  return Arr.flatten(found);
});
