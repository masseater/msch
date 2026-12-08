import { Option } from "effect";

import type { WorkspaceSettings } from "#/features/build-workspace-settings/index.ts";

/** @hime5 msch.test.repository-config.workspace Settings of a sample repository with a web app and a library, shared by tests of the repository config. */
export const WORKSPACE: WorkspaceSettings = {
  lint: {
    overrides: [],
    shadcnUi: [],
    publicEntries: ["libs/kit/src/index.ts"],
    deployEntries: ["apps/web/src/app/worker.ts"],
    siteEntries: ["apps/docs/src/app/entry.server.ts"],
  },
  members: ["apps/web", "libs/kit"],
  plugins: [],
  kinds: {},
  ignoredDirectories: [{ pattern: "!**/dist", base: "workspace" }],
  testProjects: ["apps/web"],
  tasks: { verify: ["web#verify"], test: ["web#test"], native: [] },
  devDependencies: {},
  dependencies: {},
  indexSkill: Option.none(),
  fallow: [],
};
