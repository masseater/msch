/** @hime5 msch.workspace-groups.standard */
export const WORKSPACE_GROUP = {
  apps: "apps",
  libs: "libs",
  tools: "tools",
  infra: "infra",
  plugins: "plugins",
} as const;

export const WORKSPACE_GROUPS = [
  WORKSPACE_GROUP.apps,
  WORKSPACE_GROUP.libs,
  WORKSPACE_GROUP.tools,
  WORKSPACE_GROUP.infra,
  WORKSPACE_GROUP.plugins,
] as const;
