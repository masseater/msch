import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkMissingTestTask } from "./missing-test-task.ts";

/** @hime5 msch.test.missing-test-task.build-only */
const BUILD_ONLY = `export default { run: { tasks: { build: "vp pack" } } };\n`;

/** @hime5 msch.test.missing-test-task.tested */
const TESTED = `{ build: "vp pack", test: "vp test run" }`;

const findingsIn = Effect.fn(function* findingsIn(contents: Readonly<Record<string, string>>) {
  const root = yield* gitRepositoryWith({
    "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
    ...contents,
  });
  const files = yield* RepositoryFiles;
  const problems = yield* checkMissingTestTask(root);
  return pipe(
    problems,
    Arr.map(({ file, rule }) => `${rule} ${files.relative(root, file)}`),
  );
});

/** @hime5 msch.test.missing-test-task.reports-published-packages */
const reportsPublishedPackages = Effect.gen(function* reportsPublishedPackages() {
  const found = yield* findingsIn({
    "libs/bare/package.json": `{ "name": "bare", "version": "0.1.0" }`,
    "libs/untested/package.json": `{ "name": "untested", "version": "0.1.0" }`,
    "libs/untested/vite.config.ts": BUILD_ONLY,
  });

  expect(found).toStrictEqual([
    "missing-test-task libs/bare/package.json",
    "missing-test-task libs/untested/vite.config.ts",
  ]);
});

/** @hime5 msch.test.missing-test-task.passes-tested-and-unpublished */
const passesTestedAndUnpublished = Effect.gen(function* passesTestedAndUnpublished() {
  const found = yield* findingsIn({
    "libs/helper/package.json": `{ "name": "helper", "version": "0.1.0" }`,
    "libs/helper/tasks.ts": `export const tasks = ${TESTED};\n`,
    "libs/helper/vite.config.ts": `import { tasks } from "./tasks.ts";\n\nexport default { run: { tasks } };\n`,
    "libs/hidden/package.json": `{ "name": "hidden", "version": "0.1.0", "private": true }`,
    "libs/hidden/vite.config.ts": BUILD_ONLY,
    "libs/tested/package.json": `{ "name": "tested", "version": "0.1.0" }`,
    "libs/tested/vite.config.ts": `export default { run: { tasks: ${TESTED} } };\n`,
    "libs/unreleased/package.json": `{ "name": "unreleased", "version": "0.0.0" }`,
    "libs/unreleased/vite.config.ts": BUILD_ONLY,
  });

  expect(found).toStrictEqual([]);
});

layer(fixtureLayer)("missing test task", (it) => {
  it.effect(
    "reports a published package whose release would stop because it has no test task",
    () => reportsPublishedPackages,
  );

  it.effect(
    "passes a test task that a helper builds, private packages and packages never released",
    () => passesTestedAndUnpublished,
  );
});
