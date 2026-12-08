import { RUNTIME_SECTIONS } from "@r_masseater/node-repo/kestrion";
import type { DependencySection } from "@r_masseater/node-repo/kestrion";
import { Record as Rec, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import type { WorkspaceSettings } from "#/features/build-workspace-settings/index.ts";
import { requiredStack } from "#/shared/config/index.ts";

export type DependencyRules = NonNullable<UserConfig["dependencyRules"]>;

type Allowed = NonNullable<DependencyRules["allowed"]>;

const allowedIn = (
  allowances: WorkspaceSettings["devDependencies"],
  fields: readonly DependencySection[],
): Allowed =>
  pipe(
    allowances,
    Rec.map(({ workspaces, dependencies }) => ({ workspaces, dependencies, fields: [...fields] })),
  );

/** @hime5 msch.repository-dependencies.plugin-dependencies Reason given for requiring exact versions in Claude Code plugins, which install from their own manifest and lockfile. */
export const PLUGIN_DEPENDENCIES =
  "Claude Code installs a plugin's dependencies from its own package.json and lockfile, where only exact registry versions install";

export const dependencyRulesOf = (workspace: WorkspaceSettings): DependencyRules => ({
  allowed: {
    ...allowedIn(workspace.devDependencies, ["devDependencies"]),
    ...allowedIn(workspace.dependencies, RUNTIME_SECTIONS),
  },
  banned: requiredStack,
  exactDependencies: { [PLUGIN_DEPENDENCIES]: workspace.plugins },
});
