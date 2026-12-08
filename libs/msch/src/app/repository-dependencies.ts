import { RUNTIME_SECTIONS } from "@r_masseater/node-repo/kestrion";
import type { DependencySection } from "@r_masseater/node-repo/kestrion";
import { Record as Rec, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import type { WorkspaceSettings } from "#/features/build-workspace-settings/index.ts";
import { requiredStack } from "#/shared/config/index.ts";

/** Dependency rules Vite+ checks in a workspace. */
export type DependencyRules = NonNullable<UserConfig["dependencyRules"]>;

/** Allowances of the dependency rules, keyed by dependency. */
type Allowed = NonNullable<DependencyRules["allowed"]>;

/**
 * Turns the workspace's allowances into dependency rule allowances limited to the given
 * package.json sections.
 */
const allowedIn = (
  allowances: WorkspaceSettings["devDependencies"],
  fields: readonly DependencySection[],
): Allowed =>
  pipe(
    allowances,
    Rec.map(({ workspaces, dependencies }) => ({ workspaces, dependencies, fields: [...fields] })),
  );

/**
 * Reason given for requiring exact versions in Claude Code plugins, which install from their own
 * manifest and lockfile.
 * @hime5 msch.repository-dependencies.plugin-dependencies
 */
export const PLUGIN_DEPENDENCIES =
  "Claude Code installs a plugin's dependencies from its own package.json and lockfile, where only exact registry versions install";

/**
 * Builds the dependency rules of a workspace from its settings: allowed dev and runtime
 * dependencies, the banned stack and exact versions for plugins.
 */
export const dependencyRulesOf = (workspace: WorkspaceSettings): DependencyRules => ({
  allowed: {
    ...allowedIn(workspace.devDependencies, ["devDependencies"]),
    ...allowedIn(workspace.dependencies, RUNTIME_SECTIONS),
  },
  banned: requiredStack,
  exactDependencies: { [PLUGIN_DEPENDENCIES]: workspace.plugins },
});
