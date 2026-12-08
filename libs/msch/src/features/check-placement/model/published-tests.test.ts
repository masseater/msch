import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkPublishedTests } from "./published-tests.ts";

/** Runs the published tests check on a fixture repository and lists the files it reports. */
const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const problems = yield* checkPublishedTests(root);
  return pipe(
    sortProblems(problems),
    Arr.map((problem) => repositoryFiles.relative(root, problem.file)),
  );
});

/**
 * Checks that a published workspace without test files is reported even when a sibling with a
 * similar name has tests.
 * @hime5 msch.test.published-tests.flags-untested-published-packages
 */
const flagsUntestedPublishedPackages = Effect.gen(function* flagsUntestedPublishedPackages() {
  const findings = yield* findingsFor({
    "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
    "package.json": '{ "name": "repo", "private": true }',
    "libs/kit/package.json": '{ "name": "kit" }',
    "libs/kit/src/index.ts": "export const kit = 1;\n",
    "libs/kit-extra/package.json": '{ "name": "kit-extra" }',
    "libs/kit-extra/src/index.test.ts": "test\n",
    "libs/tested/package.json": '{ "name": "tested" }',
    "libs/tested/src/app/index.test.tsx": "test\n",
    "libs/internal/package.json": '{ "name": "internal", "private": true }',
  });

  expect(findings).toStrictEqual(["libs/kit/package.json"]);
});

layer(Layer.mergeAll(nodeServicesLayer, fixtureLayer))("checkPublishedTests", (it) => {
  it.effect(
    "flags a published workspace with no test files, without counting a sibling's tests",
    () => flagsUntestedPublishedPackages,
  );
});
