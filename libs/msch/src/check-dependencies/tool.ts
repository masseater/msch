import { defineTool } from "@r_masseater/vpa";
import { Effect } from "effect";

import manifest from "#package.json" with { type: "json" };

import { listDependencies } from "./declared-dependencies.ts";
import { checkDependencies } from "./dependency-rules.ts";
import { withRetiredPackages } from "./retired-packages.ts";
import { SettingsSchema } from "./settings.ts";

/** @hime5 msch.dependency-tool.dependency-rules */
const DEPENDENCY_RULES = defineTool({
  key: "dependencyRules",
  manifest,
  module: import.meta.url,
  settings: SettingsSchema,
  check: ({ root, settings }) =>
    listDependencies(root).pipe(
      Effect.map((dependencies) => ({
        dependencies: dependencies.length,
        findings: checkDependencies(withRetiredPackages(settings), dependencies),
      })),
    ),
});

/** @internal */
export const dependencyRules = (): typeof DEPENDENCY_RULES => DEPENDENCY_RULES;
