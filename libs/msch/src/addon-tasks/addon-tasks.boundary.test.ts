import { layer } from "@effect/vitest";
import { NETWORK_ENV } from "@r_masseater/msch-vocabulary";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Record as Rec } from "effect";
import { expect } from "vite-plus/test";

import { addonTasks, addonTest } from "./addon-tasks.ts";

/** @hime5 msch.test.addon-tasks-boundary.workspace */
const WORKSPACE = `[workspace]
resolver = "3"
members = ["libs/sample/crate", "libs/sample/native/core", "libs/sample-rules/core"]
`;

/** @hime5 msch.test.addon-tasks-boundary.lock */
const LOCK = `version = 4

[[package]]
name = "sample"
version = "0.0.0"

[[package]]
name = "sample-core"
version = "0.0.0"

[[package]]
name = "sample-rules-core"
version = "0.0.0"
`;

/** @hime5 msch.test.addon-tasks-boundary.source */
const SOURCE = "pub fn answer() -> i32 { 42 }\n";

const crateOf = (name: string): string =>
  `[package]\nname = "${name}"\nversion = "0.0.0"\nedition = "2024"\n`;

/** @hime5 msch.test.addon-tasks-boundary.repository */
const REPOSITORY = {
  "Cargo.toml": WORKSPACE,
  "Cargo.lock": LOCK,
  "libs/sample/crate/Cargo.toml": crateOf("sample"),
  "libs/sample/crate/src/lib.rs": SOURCE,
  "libs/sample/native/core/Cargo.toml": crateOf("sample-core"),
  "libs/sample/native/core/src/lib.rs": SOURCE,
  "libs/sample-rules/core/Cargo.toml": crateOf("sample-rules-core"),
  "libs/sample-rules/core/src/lib.rs": SOURCE,
} as const;

/** @hime5 msch.test.addon-tasks-boundary.sample-directory */
const sampleDirectory = Effect.gen(function* sampleDirectory() {
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(REPOSITORY);
  return files.join(root, "libs/sample");
});

/** @hime5 msch.test.addon-tasks-boundary.builds-dev-and-release-tasks */
const buildsDevAndReleaseTasks = Effect.gen(function* buildsDevAndReleaseTasks() {
  const directory = yield* sampleDirectory;
  const devTasks = yield* Effect.promise(() =>
    addonTasks({
      directory,
      command: "node bin/build-native.ts",
    }),
  );
  const releaseTasks = yield* Effect.promise(() =>
    addonTasks({
      directory,
      release: true,
      command: "node bin/build-native.ts",
    }),
  );

  expect(Rec.has(devTasks, "cargo")).toBe(false);
  expect(devTasks["cargo-test"]).toMatchObject({
    command: "cargo nextest run -p sample -p sample-core --locked --no-tests=pass",
    cache: { output: [], untrackedEnv: NETWORK_ENV },
  });
  expect(releaseTasks["cargo-test"]).toMatchObject({
    command: "cargo nextest run -p sample -p sample-core --release --locked --no-tests=pass",
    cache: { output: [], untrackedEnv: NETWORK_ENV },
  });
  expect(devTasks["native"]).toMatchObject({
    command: "node bin/build-native.ts --profile dev",
    cache: { output: ["native/*.node"], untrackedEnv: NETWORK_ENV },
  });
  expect(devTasks["native:release"]).toMatchObject({
    command: "node bin/build-native.ts --profile release",
    cache: { output: ["native/release/*.node"], untrackedEnv: NETWORK_ENV },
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
    "builds cargo-test, native, native:release, build, and addonTest from a cargo workspace, and tests every crate below the directory but none beside it",
    () => buildsDevAndReleaseTasks,
  );
});
