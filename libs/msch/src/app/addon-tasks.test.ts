import { describe, expect, it } from "vite-plus/test";

import { ADDON_TEST, addonTasksOf } from "./addon-tasks.ts";

const INPUTS = [{ pattern: "native/core/src/**", base: "workspace" }] as const;

describe("addon tasks", () => {
  it("checks, tests and builds the core and node crates of the addon", () => {
    const tasks = addonTasksOf({
      crate: "lint",
      command: "node bin/build-native.ts",
      inputs: INPUTS,
    });
    expect(tasks).toHaveProperty(
      "cargo.command",
      "cargo fmt -p lint-core -p lint-node --check && cargo clippy -p lint-core -p lint-node --all-targets --locked -- -D warnings",
    );
    expect(tasks).toHaveProperty("cargo-test.command", "cargo test -p lint-core --locked");
    expect(tasks).toHaveProperty("native.command", "node bin/build-native.ts");
    expect(tasks).toHaveProperty("native.cache.input", [...INPUTS, "package.json"]);
    expect(tasks).toHaveProperty("build.dependsOn", [
      "native",
      { task: "build", from: "dependencies" },
    ]);
  });

  it("runs the crate tests in release when asked and passes the untracked env on", () => {
    const tasks = addonTasksOf({
      crate: "lint",
      command: "node bin/build-native.ts",
      inputs: INPUTS,
      release: true,
      untrackedEnv: ["HTTPS_PROXY"],
    });
    expect(tasks).toHaveProperty(
      "cargo-test.command",
      "cargo test -p lint-core --release --locked",
    );
    expect(tasks).toHaveProperty("cargo.cache.untrackedEnv", ["HTTPS_PROXY"]);
  });

  it("runs the tests after the addon and its crate tests", () => {
    expect(ADDON_TEST.dependsOn).toStrictEqual(["native", "cargo-test"]);
  });
});
