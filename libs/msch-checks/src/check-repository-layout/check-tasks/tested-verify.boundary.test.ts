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
    "libs/direct/package.json": `{ "name": "direct" }`,
    "libs/direct/vite.config.ts": `export default {\n  run: {\n    tasks: {\n      verify: { command: "vp test run" },\n    },\n  },\n};\n`,
    "libs/runner/package.json": `{ "name": "runner" }`,
    "libs/runner/vite.config.ts": `export default {\n  run: {\n    tasks: {\n      verify: "vp run --concurrency-limit 1 test",\n    },\n  },\n};\n`,
    "libs/borrower/package.json": `{ "name": "borrower" }`,
    "libs/borrower/vite.config.ts": `export default {\n  run: {\n    tasks: {\n      verify: { command: [], dependsOn: ["clean#test", "clean#build", "cargo#lint"] },\n    },\n  },\n};\n`,
    "libs/clean/package.json": `{ "name": "clean" }`,
    "libs/clean/vite.config.ts": `export default {\n  run: {\n    tasks: {\n      "cargo-test": "cargo test -p core",\n      test: { command: "vp test run", dependsOn: ["cargo-test"] },\n      verify: { command: [], dependsOn: ["build"] },\n    },\n  },\n};\n`,
  });
  const files = yield* RepositoryFiles;
  const problems = yield* checkTestedVerify(root);

  expect(
    pipe(
      problems,
      Arr.map(
        ({ file, line, column }) =>
          `${files.relative(root, file)}:${String(line)}:${String(column)}`,
      ),
    ),
  ).toStrictEqual([
    "libs/borrower/vite.config.ts:4:42",
    "libs/borrower/vite.config.ts:4:71",
    "libs/cargo/vite.config.ts:5:40",
    "libs/direct/vite.config.ts:4:26",
    "libs/nextest/vite.config.ts:4:42",
    "libs/runner/vite.config.ts:4:15",
    "libs/tested/vite.config.ts:5:51",
  ]);
});

layer(fixtureLayer)("tested verify", (it) => {
  it.effect(
    "reports a workspace verify that runs tests itself, through its own tasks or through another workspace, and passes tests kept under test",
    () => reportsVerifyThatRunsTests,
  );
});
