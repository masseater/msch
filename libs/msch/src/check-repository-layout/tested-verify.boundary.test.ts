import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkTestedVerify } from "./tested-verify.ts";

/** @hime5 msch.test.tested-verify.workspace-manifest */
const WORKSPACE = "packages:\n  - libs/*\n";

/** @hime5 msch.test.tested-verify.reports-verify-that-runs-tests */
const reportsVerifyThatRunsTests = Effect.gen(function* reportsVerifyThatRunsTests() {
  const root = yield* gitRepositoryWith({
    "pnpm-workspace.yaml": WORKSPACE,
    "libs/tested/package.json": `{ "name": "tested" }`,
    "libs/tested/vite.config.ts": `export default {\n  run: {\n    tasks: {\n      test: "vp test run",\n      verify: { command: [], dependsOn: ["build", "test"] },\n    },\n  },\n};\n`,
    "libs/cargo/package.json": `{ "name": "cargo" }`,
    "libs/cargo/vite.config.ts": `export default {\n  run: {\n    tasks: {\n      verify: { command: [], dependsOn: ["lint"] },\n      lint: { command: [], dependsOn: ["cargo"] },\n      cargo: { command: "cargo clippy && cargo test -p core" },\n    },\n  },\n};\n`,
    "libs/nextest/package.json": `{ "name": "nextest" }`,
    "libs/nextest/vite.config.ts": `export default {\n  run: {\n    tasks: {\n      verify: { command: [], dependsOn: ["units"] },\n      units: "cargo nextest run -p core",\n    },\n  },\n};\n`,
    "libs/clean/package.json": `{ "name": "clean" }`,
    "libs/clean/vite.config.ts": `export default {\n  run: {\n    tasks: {\n      "cargo-test": "cargo test -p core",\n      test: { command: "vp test run", dependsOn: ["cargo-test"] },\n      verify: { command: [], dependsOn: ["build"] },\n    },\n  },\n};\n`,
  });
  const files = yield* RepositoryFiles;
  const problems = yield* checkTestedVerify(root);

  expect(
    pipe(
      problems,
      Arr.map(({ file, rule, line }) => `${rule} ${files.relative(root, file)}:${String(line)}`),
    ),
  ).toStrictEqual([
    "tested-verify libs/cargo/vite.config.ts:5",
    "tested-verify libs/nextest/vite.config.ts:4",
    "tested-verify libs/tested/vite.config.ts:5",
  ]);
});

layer(fixtureLayer)("tested verify", (it) => {
  it.effect(
    "reports a workspace verify that reaches the test task or a test command, and passes tests kept under test",
    () => reportsVerifyThatRunsTests,
  );
});
