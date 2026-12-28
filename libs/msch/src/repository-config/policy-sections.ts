import { recommended } from "@r_masseater/hime5-rules";
import { defaultAllowances } from "@r_masseater/msch-checks/ban-comments";
import { fu4Of } from "@r_masseater/msch-checks/guard-workflows";
import { commitLintConfig } from "@r_masseater/msch-checks/repository-commit";
import { markdownOf, structureOf } from "@r_masseater/msch-oxlint/define-lint-preset";
import { exempt } from "@r_masseater/msch-vocabulary";
import type { UserConfig } from "vite-plus";

import type { lintOf } from "#/repository-lint/index.ts";

type WorkspaceSettings = Parameters<typeof lintOf>[0];

/** @hime5 msch.distributed-config.staged */
const STAGED = { "*": "vp fmt --no-error-on-unmatched-pattern" };

/** @hime5 msch.distributed-config.format */
const FORMAT = {
  ignorePatterns: exempt,
  sortImports: true,
  sortPackageJson: true,
};

/** @internal */
export const policySections = (
  workspace: WorkspaceSettings,
  zizmorOnline: boolean,
): Partial<UserConfig> => ({
  msch: { comments: { allow: defaultAllowances() } },
  y8: markdownOf(workspace.indexSkill),
  fu4: fu4Of(zizmorOnline),
  wism: structureOf({
    members: workspace.members,
    plugins: workspace.plugins,
    packagedPlugins: workspace.packagedPlugins,
    crates: workspace.crates,
    ignorePatterns: exempt,
  }),
  hime5: recommended(),
  commitlint: commitLintConfig(),
  staged: STAGED,
  fmt: FORMAT,
});
