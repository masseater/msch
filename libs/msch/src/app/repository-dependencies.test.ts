import { Option } from "effect";
import { describe, expect, it } from "vite-plus/test";

import type { WorkspaceSettings } from "#/features/build-workspace-settings/index.ts";

import { PLUGIN_DEPENDENCIES, dependencyRulesOf } from "./repository-dependencies.ts";

/**
 * Workspace settings with one app and one library, the base the dependency rule tests vary.
 * @hime5 msch.test.repository-dependencies.workspace
 */
const WORKSPACE: WorkspaceSettings = {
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

describe("dependencyRulesOf", () => {
  it("allows a banned package only in the manifest field its reason names", () => {
    const allowance = { workspaces: ["apps/web"], dependencies: ["x"] };
    const RUNTIME_FIELDS = ["dependencies", "peerDependencies", "optionalDependencies"];
    const allowing = dependencyRulesOf({
      ...WORKSPACE,
      devDependencies: { "apps/web: tests": allowance },
      dependencies: { "apps/web: screen": allowance },
    });

    expect(allowing).toHaveProperty(["allowed"], {
      "apps/web: tests": { ...allowance, fields: ["devDependencies"] },
      "apps/web: screen": { ...allowance, fields: RUNTIME_FIELDS },
    });
  });

  it("requires exact versions in the dependencies of Claude Code plugins and leaves them out of the version comparison", () => {
    const withPlugin = dependencyRulesOf({ ...WORKSPACE, plugins: ["plugins/sample"] });

    expect(withPlugin).toHaveProperty(["exactDependencies"], {
      [PLUGIN_DEPENDENCIES]: ["plugins/sample"],
    });
  });
});
