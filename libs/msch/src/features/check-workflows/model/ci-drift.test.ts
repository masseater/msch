import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles, nodeServicesLayer } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkCiDrift } from "./ci-drift.ts";

/** Joins lines into file text ending with a newline. */
const lines = (text: readonly string[]): string => pipe([...text, ""], Arr.join("\n"));

/**
 * Workflow whose job runs vp after a plain checkout instead of the shared setup action.
 * @hime5 msch.test.ci-drift.hand-written
 */
const HAND_WRITTEN = lines([
  "jobs:",
  "  verify:",
  "    runs-on: ubuntu-latest",
  "    steps:",
  "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
  "      - run: vp run verify",
]);

/**
 * Checks that a job running vp without the shared setup is flagged, along with the missing cache
 * and Renovate workflows.
 * @hime5 msch.test.ci-drift.flags-job-without-shared-setup
 */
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

/**
 * Branch-updating workflow that no longer matches the template msch generates.
 * @hime5 msch.test.ci-drift.stale-queue
 */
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

/**
 * Checks that a queue workflow differing from its template is reported.
 * @hime5 msch.test.ci-drift.flags-drifted-queue-workflow
 */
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

/**
 * Checks that a repository whose workflows never run vp gets no findings.
 * @hime5 msch.test.ci-drift.ignores-repository-without-vp
 */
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
