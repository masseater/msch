import { layer } from "@effect/vitest";
import { Array as Arr, Effect, Layer, pipe } from "effect";
import { expect } from "vite-plus/test";

import { sortProblems } from "#/shared/lib/problem.ts";
import { RepositoryFiles, nodeServicesLayer } from "#/shared/lib/repository-files.ts";
import { fixtureLayer, gitRepositoryWith } from "#/shared/lib/repository.test.support.ts";

import { checkCiDrift } from "./ci-drift.ts";

const lines = (text: readonly string[]): string => pipe([...text, ""], Arr.join("\n"));

const HAND_WRITTEN = lines([
  "jobs:",
  "  verify:",
  "    runs-on: ubuntu-latest",
  "    steps:",
  "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
  "      - run: vp run verify",
]);

const flagsAJobThatRunsVpWithoutTheSharedSetup = Effect.gen(
  function* flagsAJobThatRunsVpWithoutTheSharedSetup() {
    const repositoryFiles = yield* RepositoryFiles;
    const root = yield* gitRepositoryWith({ ".github/workflows/verify.yml": HAND_WRITTEN });
    const problems = yield* checkCiDrift(root);

    expect(
      pipe(
        sortProblems(problems),
        Arr.map((problem) => `${repositoryFiles.relative(root, problem.file)} ${problem.rule}`),
      ),
    ).toStrictEqual([
      ".github/workflows/cache.yml ci-setup",
      ".github/workflows/verify-renovate.yml ci-setup",
      ".github/workflows/verify.yml ci-setup",
    ]);
  },
);

const STALE_QUEUE = lines([
  "name: update-branches",
  "on:",
  "  pull_request:",
  "    types: [auto_merge_enabled]",
  "jobs:",
  "  update:",
  "    runs-on: ubuntu-latest",
  "    steps:",
  "      - uses: example-org/tools/.github/shared-actions/update-branches@5e76f3a93f86e75256944671d89b5d0bca0ed0fd",
]);

const flagsAQueueWorkflowThatDriftedFromTheTemplate = Effect.gen(
  function* flagsAQueueWorkflowThatDriftedFromTheTemplate() {
    const repositoryFiles = yield* RepositoryFiles;
    const root = yield* gitRepositoryWith({
      ".github/workflows/verify.yml": HAND_WRITTEN,
      ".github/workflows/update-branches.yml": STALE_QUEUE,
    });
    const problems = yield* checkCiDrift(root);

    expect(
      pipe(
        sortProblems(problems),
        Arr.filter(({ rule }) => rule === "ci-template-workflow"),
        Arr.map((problem) => repositoryFiles.relative(root, problem.file)),
      ),
    ).toStrictEqual([".github/workflows/update-branches.yml"]);
  },
);

const ignoresARepositoryWhereNoJobRunsVp = Effect.gen(
  function* ignoresARepositoryWhereNoJobRunsVp() {
    const root = yield* gitRepositoryWith({
      ".github/workflows/lint.yml": lines([
        "jobs:",
        "  lint:",
        "    steps:",
        "      - run: echo hello",
      ]),
    });
    const problems = yield* checkCiDrift(root);

    expect(problems).toStrictEqual([]);
  },
);

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer))("ci drift", (it) => {
  it.effect(
    "flags a job that runs vp without the shared setup",
    () => flagsAJobThatRunsVpWithoutTheSharedSetup,
  );

  it.effect(
    "flags a queue workflow that drifted from the template",
    () => flagsAQueueWorkflowThatDriftedFromTheTemplate,
  );

  it.effect("ignores a repository where no job runs vp", () => ignoresARepositoryWhereNoJobRunsVp);
});
