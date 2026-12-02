import { RUNTIME_SECTIONS } from "@r_masseater/masseater-utils/kestrion";
import type { DependencySection } from "@r_masseater/masseater-utils/kestrion";
import { Record as Rec, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import type { WorkspaceSettings } from "#/features/build-workspace-settings/index.ts";
import { requiredStack } from "#/features/define-lint-preset/index.ts";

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

export const PLUGIN_DEPENDENCIES =
  "Claude Code installs a plugin's dependencies from its own package.json and lockfile, where only exact registry versions install";

export const dependencyRulesOf = (workspace: WorkspaceSettings): DependencyRules => ({
  allowed: {
    ...allowedIn(workspace.devDependencies, ["devDependencies"]),
    ...allowedIn(workspace.dependencies, RUNTIME_SECTIONS),
  },
  banned: requiredStack,
  exactDependencies: { [PLUGIN_DEPENDENCIES]: workspace.plugins },
  peerRanges: "intersect",
});
