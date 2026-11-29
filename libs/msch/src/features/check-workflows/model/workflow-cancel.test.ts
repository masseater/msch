import { layer } from "@effect/vitest";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { sortProblems } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import { fixtureLayer, gitRepositoryWith } from "#/shared/lib/repository.test.support.ts";

import { checkWorkflowCancel } from "./workflow-cancel.ts";

const EXPRESSION_START = "${{";

const lines = (text: readonly string[]): string => pipe([...text, ""], Arr.join("\n"));

const WORKFLOWS = {
  ".github/workflows/verify.yml": lines([
    "on:",
    "  push:",
    "    branches: [main]",
    "concurrency:",
    "  group: verify",
    "  cancel-in-progress: true",
    "jobs:",
    "  verify:",
    "    concurrency:",
    "      group: verify",
    "      cancel-in-progress: true",
  ]),
  ".github/workflows/deploy.yml": lines([
    "on: [push, workflow_dispatch]",
    "concurrency:",
    "  group: deploy",
    "  cancel-in-progress: true",
  ]),
  ".github/workflows/queue.yml": lines([
    "on:",
    "  push:",
    "concurrency:",
    "  group: queue",
    `  cancel-in-progress: ${EXPRESSION_START} github.ref != 'refs/heads/main' }}`,
  ]),
  ".github/workflows/pull.yml": lines([
    "on:",
    "  pull_request:",
    "concurrency:",
    "  group: pull",
    "  cancel-in-progress: true",
  ]),
  ".github/workflows/plain.yml": lines([
    "on: push",
    "concurrency:",
    "  group: plain",
    "jobs:",
    "  build:",
    "    concurrency:",
    "      group: build",
    "      cancel-in-progress: true",
  ]),
};

const flagsWorkflowCancelOnPush = Effect.gen(function* flagsWorkflowCancelOnPush() {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(WORKFLOWS);
  const problems = yield* checkWorkflowCancel(root);
  expect(
    pipe(
      sortProblems(problems),
      Arr.map(
        (problem) =>
          `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)}:${String(problem.column)} ${problem.rule}`,
      ),
    ),
  ).toStrictEqual([
    ".github/workflows/deploy.yml:4:3 workflow-cancel",
    ".github/workflows/verify.yml:6:3 workflow-cancel",
  ]);
});

layer(fixtureLayer)("workflow cancel", (it) => {
  it.effect(
    "flags cancel-in-progress on the workflow concurrency of a push",
    () => flagsWorkflowCancelOnPush,
  );
});
