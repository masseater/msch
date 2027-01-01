import { defaultSkills } from "@r_masseater/msch-checks/check-skills";
import type { UserConfig } from "vite-plus";

import { dependencyRulesOf } from "#/repository-dependencies/index.ts";
import { lintOf } from "#/repository-lint/index.ts";
import { SECRETS, TEXTLINT } from "#/repository-text/index.ts";

import { policySections } from "./policy-sections.ts";
import { dependenciesFor } from "./tool-dependencies.ts";

type WorkspaceSettings = Parameters<typeof lintOf>[0];

/** @internal */
export const distributedConfig = (
  workspace: WorkspaceSettings,
  cargo: Parameters<typeof dependenciesFor>[0],
  zizmorOnline: boolean,
): UserConfig => ({
  ...policySections(workspace, zizmorOnline),
  h56m: SECRETS,
  dependencyRules: dependencyRulesOf(workspace),
  textlint: TEXTLINT,
  attw: {},
  dependencies: dependenciesFor(cargo),
  skills: defaultSkills(),
  test: { projects: [...workspace.testProjects], passWithNoTests: true },
  lint: lintOf(workspace),
});
