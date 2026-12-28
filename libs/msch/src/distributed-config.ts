import { recommended } from "@r_masseater/hime5-rules";
import type { UserConfig } from "vite-plus";

import { DEFAULT_ALLOWANCES } from "#/ban-comments/index.ts";
import { exempt, markdownOf, structureOf } from "#/define-lint-preset/index.ts";
import { fu4Of } from "#/guard-workflows/index.ts";

import { COMMIT_LINT } from "./repository-commit.ts";
import { dependencyRulesOf } from "./repository-dependencies.ts";
import { lintOf } from "./repository-lint.ts";
import { SECRETS, TEXTLINT } from "./repository-text.ts";
import { dependenciesFor } from "./tool-dependencies.ts";

type WorkspaceSettings = Parameters<typeof lintOf>[0];

/** @hime5 msch.distributed-config.staged */
const STAGED = { "*": "vp fmt --no-error-on-unmatched-pattern" };

/** @hime5 msch.distributed-config.format */
const FORMAT = {
  ignorePatterns: exempt,
  sortImports: true,
  sortTailwindcss: true,
  sortPackageJson: true,
};

/** @internal */
export const distributedConfig = (
  workspace: WorkspaceSettings,
  cargo: Parameters<typeof dependenciesFor>[0],
  zizmorOnline: boolean,
): UserConfig => ({
  msch: { comments: { allow: DEFAULT_ALLOWANCES } },
  y8: markdownOf(workspace.indexSkill),
  fu4: fu4Of(zizmorOnline),
  wism: structureOf({
    members: workspace.members,
    plugins: workspace.plugins,
    crates: workspace.crates,
    ignorePatterns: exempt,
  }),
  h56m: SECRETS,
  hime5: recommended(),
  dependencyRules: dependencyRulesOf(workspace),
  commitlint: COMMIT_LINT,
  textlint: TEXTLINT,
  attw: {},
  dependencies: dependenciesFor(cargo),
  skills: {},
  test: { projects: [...workspace.testProjects], passWithNoTests: true },
  staged: STAGED,
  fmt: FORMAT,
  lint: lintOf(workspace),
});
