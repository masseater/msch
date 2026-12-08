import { layer } from "@effect/vitest";
import { fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { findingsFor } from "./findings.test.support.ts";

/**
 * Runs the publish-trigger check on a publish workflow that runs msch publish under the given
 * triggers.
 */
const publishTriggerOf = (trigger: string): ReturnType<typeof findingsFor> =>
  findingsFor(
    {
      ".github/workflows/publish.yml": `on:\n${trigger}jobs:\n  publish:\n    runs-on: ubuntu-latest\n    steps:\n      - run: msch publish npm\n`,
    },
    ["publish-trigger"],
  );

/**
 * Checks that a publish job started by a push is reported while dispatch and workflow_call are
 * accepted.
 * @hime5 msch.test.publish-trigger.reports-publish-on-push
 */
const reportsPublishOnPush = Effect.gen(function* reportsPublishOnPush() {
  const onPush = yield* publishTriggerOf("  push:\n    branches: [main]\n");
  const onDispatch = yield* publishTriggerOf("  workflow_dispatch:\n");
  const onCall = yield* publishTriggerOf("  workflow_dispatch:\n  workflow_call:\n");

  expect([onPush, onDispatch, onCall]).toStrictEqual([
    [".github/workflows/publish.yml:1 publish-trigger"],
    [],
    [],
  ]);
});

/**
 * Runs the publish-trigger check on a workflow that calls the shared publish workflow under the
 * given triggers.
 */
const callerOf = (trigger: string): ReturnType<typeof findingsFor> =>
  findingsFor(
    {
      ".github/workflows/publish.yml": `on:\n${trigger}jobs:\n  publish:\n    uses: example/tools/.github/workflows/publish.yml@0123456789abcdef0123456789abcdef01234567\n`,
    },
    ["publish-trigger"],
  );

/**
 * Checks that calling the shared publish workflow on push is reported while a dispatch is accepted.
 * @hime5 msch.test.publish-trigger.reports-shared-publish-on-push
 */
const reportsTheSharedPublishOnPush = Effect.gen(function* reportsTheSharedPublishOnPush() {
  const onPush = yield* callerOf("  push:\n    branches: [main]\n");
  const onDispatch = yield* callerOf("  workflow_dispatch:\n");

  expect([onPush, onDispatch]).toStrictEqual([
    [".github/workflows/publish.yml:1 publish-trigger"],
    [],
  ]);
});

/**
 * Checks that a workflow using release-please is reported at the step that uses it.
 * @hime5 msch.test.publish-trigger.reports-release-please
 */
const reportsReleasePlease = Effect.gen(function* reportsReleasePlease() {
  const found = yield* findingsFor(
    {
      ".github/workflows/release.yml":
        "on: push\njobs:\n  release:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: googleapis/release-please-action@v4\n",
    },
    ["release-please"],
  );

  expect(found).toStrictEqual([".github/workflows/release.yml:6 release-please"]);
});

/** A release workflow that dispatches the publish, followed by the given extra step. */
const releaseSteps = (proposal: string): Readonly<Record<string, string>> => ({
  ".github/workflows/release.yml": `on: push\njobs:\n  release:\n    runs-on: ubuntu-latest\n    steps:\n      - run: vp exec msch publish dispatch main\n${proposal}`,
});

/**
 * Expects a finding when a release workflow dispatches without proposing the release pull request.
 * @hime5 msch.test.publish-trigger.reports-dispatch-without-proposal
 */
const reportsDispatchWithoutProposal = Effect.gen(function* reportsDispatchWithoutProposal() {
  const alone = yield* findingsFor(releaseSteps(""), ["release-proposal"]);
  const proposed = yield* findingsFor(
    releaseSteps("      - run: vp exec msch publish propose main\n"),
    ["release-proposal"],
  );

  expect([alone, proposed]).toStrictEqual([
    [".github/workflows/release.yml:6 release-proposal"],
    [],
  ]);
});

/**
 * Checks that a queue setting on a concurrency group is reported.
 * @hime5 msch.test.publish-trigger.reports-queued-concurrency
 */
const reportsQueuedConcurrency = Effect.gen(function* reportsQueuedConcurrency() {
  const found = yield* findingsFor(
    {
      ".github/workflows/ci.yml":
        "on: push\nconcurrency:\n  group: ci\n  queue: max\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo ok\n",
    },
    ["workflow-queue"],
  );

  expect(found).toStrictEqual([".github/workflows/ci.yml:4 workflow-queue"]);
});

layer(fixtureLayer)("publish and queue policy", (it) => {
  it.effect("reports a publish job that a push starts", () => reportsPublishOnPush);

  it.effect(
    "reports a call of the shared publish workflow that a push starts",
    () => reportsTheSharedPublishOnPush,
  );

  it.effect("reports release-please", () => reportsReleasePlease);

  it.effect(
    "reports a dispatch of the release without the proposal that raises the versions",
    () => reportsDispatchWithoutProposal,
  );

  it.effect("reports queue on a concurrency group", () => reportsQueuedConcurrency);
});
