import { Option } from "effect";
import { describe, expect, it } from "vite-plus/test";

import type { WorkspaceSettings } from "#/features/build-workspace-settings/index.ts";

import { tasksOf } from "./repository-tasks.ts";

const WORKSPACE: WorkspaceSettings = {
  lint: { overrides: [], shadcnUi: [], publicEntries: [], deployEntries: [], siteEntries: [] },
  members: ["libs/kit"],
  ignoredDirectories: [],
  testProjects: ["libs/kit"],
  tasks: { verify: [], test: [], native: [] },
  devDependencies: {},
  dependencies: {},
  indexSkill: Option.none(),
  articles: [],
};

const USAGE = { endpoint: "https://usage.example", apiKeyEnv: "USAGE_KEY" };

describe("usage", () => {
  it("leaves the checks unmetered and adds no usage task without usage", () => {
    const tasks = tasksOf({ workspace: WORKSPACE, commands: {}, usage: Option.none() });
    expect(tasks).not.toHaveProperty("usage");
    expect(tasks).toHaveProperty("msch.command", "msch");
  });

  it("meters the checks and sends the counters after them when usage is set", () => {
    const tasks = tasksOf({ workspace: WORKSPACE, commands: {}, usage: Option.some(USAGE) });
    expect(tasks).toHaveProperty(
      "msch.command",
      'USAGE_METER_SPOOL="$PWD/node_modules/.cache/usage-meter" msch',
    );
    expect(tasks).toHaveProperty("usage", {
      command: "msch usage --endpoint https://usage.example --api-key-env USAGE_KEY",
      dependsOn: ["check", "msch"],
      cache: false,
    });
    expect(tasks).toHaveProperty("verify.dependsOn", expect.arrayContaining(["usage"]));
  });

  it("sends without a key flag when the endpoint takes no key", () => {
    const tasks = tasksOf({
      workspace: WORKSPACE,
      commands: {},
      usage: Option.some({ endpoint: "https://usage.example" }),
    });
    expect(tasks).toHaveProperty("usage.command", "msch usage --endpoint https://usage.example");
  });
});
