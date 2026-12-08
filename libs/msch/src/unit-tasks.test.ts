import { describe, expect, it } from "vite-plus/test";

import { unitTasksOf } from "./unit-tasks.ts";

/** @hime5 msch.test.unit-tasks.packages */
const PACKAGES = [
  { directory: "libs/app", unrelated: [] },
  { directory: "libs/kit", unrelated: ["libs/app"] },
];

/** @hime5 msch.test.unit-tasks.options */
const OPTIONS = {
  units: [],
  compat: { workspaces: PACKAGES, inCi: false },
  treeShaking: PACKAGES,
  run: (command: string): string => command,
  inputs: [{ auto: true }],
};

describe("compat", () => {
  it("checks each workspace in a task of its own, one after another and only after msch, so the heaviest tasks never share memory", () => {
    const { units, compat } = unitTasksOf(OPTIONS);

    expect(compat.dependsOn).toStrictEqual(["compat:libs/app", "compat:libs/kit"]);
    expect(units).toHaveProperty(["compat:libs/app", "dependsOn"], ["msch"]);
    expect(units).toHaveProperty(["compat:libs/kit", "dependsOn"], ["compat:libs/app"]);
    expect(units).toHaveProperty(["compat:libs/kit", "command"], "msch publish compat 'libs/kit'");
  });

  it("keys a workspace's task on the root dependency files and on no workspace outside what it packs", () => {
    const { units } = unitTasksOf(OPTIONS);

    expect(units).toHaveProperty(
      ["compat:libs/kit", "cache", "input"],
      expect.arrayContaining(["!libs/app/**", "!.agents/skills/*/**", "pnpm-lock.yaml"]),
    );
  });

  it("archives no output, so the builds and tarballs a check leaves behind stay out of the remote cache", () => {
    const { units } = unitTasksOf(OPTIONS);

    expect(units).toHaveProperty(["compat:libs/kit", "cache", "output"], []);
  });

  it("leaves the workspace tasks out of compat in CI, where the compat jobs run them", () => {
    const { units, compat } = unitTasksOf({
      ...OPTIONS,
      compat: { workspaces: PACKAGES, inCi: true },
    });

    expect(compat.dependsOn).toStrictEqual([]);
    expect(units).toHaveProperty(["compat:libs/kit", "command"], "msch publish compat 'libs/kit'");
  });
});

describe("tree-shaking", () => {
  it("checks each packed workspace in a task of its own after msch, keyed on no workspace outside what it bundles", () => {
    const { units, treeShaking } = unitTasksOf(OPTIONS);

    expect(treeShaking.dependsOn).toStrictEqual(["tree-shaking:libs/app", "tree-shaking:libs/kit"]);
    expect(units).toHaveProperty(["tree-shaking:libs/app", "dependsOn"], ["msch"]);
    expect(units).toHaveProperty(
      ["tree-shaking:libs/kit", "command"],
      "msch tree-shaking 'libs/kit'",
    );
    expect(units).toHaveProperty(
      ["tree-shaking:libs/kit", "cache", "input"],
      expect.arrayContaining(["!libs/app/**"]),
    );
  });
});
