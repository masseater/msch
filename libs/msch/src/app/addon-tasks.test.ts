import { describe, expect, it } from "vite-plus/test";

import { ADDON_TEST, addonTasksOf } from "./addon-tasks.ts";

/**
 * Source globs of the addon's core crate that its native build must track as cache inputs.
 * @hime5 msch.test.addon-tasks.inputs
 */
const INPUTS = [{ pattern: "native/core/src/**", base: "workspace" }] as const;

/**
 * Native addon declaration of a lint crate with its build command and inputs, from which the
 * generated tasks are checked.
 * @hime5 msch.test.addon-tasks.addon
 */
const ADDON = { crate: "lint", command: "node bin/build-native.ts", inputs: INPUTS } as const;

describe("addon tasks", () => {
  it("tests and builds the core and node crates of the addon and leaves the lint to the root cargo task", () => {
    const tasks = addonTasksOf(ADDON);

    expect(tasks).not.toHaveProperty("cargo");
    expect(tasks).toHaveProperty("cargo-test.command", "cargo test -p lint-core --locked");
    expect(tasks).toHaveProperty("native.cache.input", [...INPUTS, "package.json"]);
    expect(tasks).toHaveProperty("build.dependsOn", [
      "native",
      { task: "build", from: "dependencies" },
    ]);
  });

  it("builds the addon the checks load in dev and the published one in release", () => {
    const tasks = addonTasksOf(ADDON);

    expect(tasks).toHaveProperty("native.command", "node bin/build-native.ts --profile dev");
    expect(tasks).toHaveProperty("native.cache.output", ["native/*.node"]);
    expect(tasks).toHaveProperty(
      "native:release.command",
      "node bin/build-native.ts --profile release",
    );
    expect(tasks).toHaveProperty("native:release.cache.output", ["native/release/*.node"]);
  });

  it("runs the crate tests in release when asked and passes the untracked env on", () => {
    const tasks = addonTasksOf({
      ...ADDON,
      release: true,
      untrackedEnv: ["HTTPS_PROXY"],
    });

    expect(tasks).toHaveProperty(
      "cargo-test.command",
      "cargo test -p lint-core --release --locked",
    );
    expect(tasks).toHaveProperty("cargo-test.cache.untrackedEnv", ["HTTPS_PROXY"]);
  });

  it("runs the tests after the addon and its crate tests", () => {
    expect(ADDON_TEST.dependsOn).toStrictEqual(["native", "cargo-test"]);
  });
});
