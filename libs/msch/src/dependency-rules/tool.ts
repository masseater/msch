import {
  dependencySettingsSchema,
  checkDependencies,
  listDependencies,
  withRemotionVideos,
  withRetiredPackages,
} from "@r_masseater/msch-checks/check-dependencies";
import { defineTool } from "@r_masseater/vpa";
import { Effect } from "effect";

import manifest from "#package.json" with { type: "json" };

/** @hime5 msch.dependency-tool.dependency-rules */
const DEPENDENCY_RULES = defineTool({
  key: "dependencyRules",
  manifest,
  module: import.meta.url,
  settings: dependencySettingsSchema(),
  check: ({ root, settings }) =>
    listDependencies(root).pipe(
      Effect.map((dependencies) => ({
        dependencies: dependencies.length,
        findings: checkDependencies(
          withRemotionVideos(withRetiredPackages(settings), dependencies),
          dependencies,
        ),
      })),
    ),
});

/** @internal */
export const dependencyRules = (): typeof DEPENDENCY_RULES => DEPENDENCY_RULES;
