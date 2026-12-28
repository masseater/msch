import { layer } from "@effect/vitest";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Record as Rec } from "effect";
import { expect } from "vite-plus/test";

import { addonTasks, addonTest } from "./addon-tasks.ts";

/** @hime5 msch.test.addon-tasks-boundary.crate */
const CRATE = `[package]
name = "sample-core"
version = "0.0.0"
edition = "2024"

[workspace]
`;

/** @hime5 msch.test.addon-tasks-boundary.lock */
const LOCK = `version = 4

[[package]]
name = "sample-core"
version = "0.0.0"
`;

/** @hime5 msch.test.addon-tasks-boundary.builds-dev-and-release-tasks */
const buildsDevAndReleaseTasks = Effect.gen(function* buildsDevAndReleaseTasks() {
  const root = yield* gitRepositoryWith({
    "Cargo.toml": CRATE,
    "Cargo.lock": LOCK,
    "src/lib.rs": "pub fn answer() -> i32 { 42 }\n",
  });
  const devTasks = yield* Effect.promise(() =>
    addonTasks({
      directory: root,
      crate: "sample",
      command: "node bin/build-native.ts",
      untrackedEnv: ["HTTPS_PROXY"],
    }),
  );
  const releaseTasks = yield* Effect.promise(() =>
    addonTasks({
      directory: root,
      crate: "sample",
      release: true,
      command: "node bin/build-native.ts",
    }),
  );

  expect(Rec.has(devTasks, "cargo")).toBe(false);
  expect(devTasks["cargo-test"]).toMatchObject({
    command: "cargo nextest run -p sample-core --locked --no-tests=pass",
    cache: { output: [], untrackedEnv: ["HTTPS_PROXY"] },
  });
  expect(releaseTasks["cargo-test"]).toMatchObject({
    command: "cargo nextest run -p sample-core --release --locked --no-tests=pass",
    cache: { output: [], untrackedEnv: [] },
  });
  expect(devTasks["native"]).toMatchObject({
    command: "node bin/build-native.ts --profile dev",
    cache: { output: ["native/*.node"], untrackedEnv: ["HTTPS_PROXY"] },
  });
  expect(devTasks["native:release"]).toMatchObject({
    command: "node bin/build-native.ts --profile release",
    cache: { output: ["native/release/*.node"], untrackedEnv: ["HTTPS_PROXY"] },
  });
  expect(devTasks["build"]).toMatchObject({
    command: "vp pack",
    dependsOn: ["native", { task: "build", from: "dependencies" }],
  });
  expect(addonTest()).toMatchObject({
    command: "vp test run",
    dependsOn: ["native", "cargo-test"],
  });
});

layer(fixtureLayer)("addonTasks", (it) => {
  it.effect(
    "builds cargo-test, native, native:release, build, and addonTest from a crate workspace",
    () => buildsDevAndReleaseTasks,
  );
});
