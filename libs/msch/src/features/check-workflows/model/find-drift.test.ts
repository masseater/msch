import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

import { CACHE_WORKFLOW_SOURCE, ACTIONS_REF, actionPath } from "./shared-actions.ts";
import { findCiDrift, syncCi } from "./sync-ci.ts";
import { directoryWith, lines } from "./workflow-fixture.test.support.ts";

/**
 * Commit that differs from the current shared actions ref, used to pin a second job elsewhere.
 * @hime5 msch.test.find-drift.other-ref
 */
const OTHER_REF = "1111111111111111111111111111111111111111";

/**
 * Path by which a workflow calls the shared verify action.
 * @hime5 msch.test.find-drift.verify-use
 */
const VERIFY_USE = actionPath("verify");

/**
 * Workflow written by hand with checkout, cache and a vp run step instead of the shared setup
 * actions.
 * @hime5 msch.test.find-drift.hand-written-workflow
 */
const HAND_WRITTEN = lines(
  "jobs:",
  "  verify:",
  "    steps:",
  "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
  "      - uses: actions/cache@55cc8345863c7cc4c66a329aec7e433d2d1c52a9",
  "        with:",
  "          path: ~/.cache/vpa/tools",
  "      - run: vp run verify",
);

/**
 * Workflow whose two jobs pin the shared verify action to different commits.
 * @hime5 msch.test.find-drift.two-refs-workflow
 */
const TWO_REFS = lines(
  "jobs:",
  "  a:",
  "    steps:",
  `      - uses: ${VERIFY_USE}@${ACTIONS_REF}`,
  "  b:",
  "    steps:",
  `      - uses: ${VERIFY_USE}@${OTHER_REF}`,
);

/** Lists the files reported for one drift reason, relative to the fixture root and sorted. */
const relativeFiles = (
  root: string,
  drift: readonly { readonly file: string; readonly reason: string }[],
  reason: string,
): readonly string[] =>
  Arr.sort(
    pipe(
      drift,
      Arr.filter((found) => found.reason === reason),
      Arr.map(({ file }) => pipe(file, Str.slice(root.length))),
    ),
    Str.Order,
  );

/**
 * Checks that a hand-written workflow is reported as needing setup and that nothing is reported
 * after the sync ran.
 * @hime5 msch.test.find-drift.reports-ci-changes
 */
const reportsWhatVpaCiWouldChange = Effect.gen(function* reportsDrift() {
  const root = yield* directoryWith({ ".github/workflows/verify.yml": HAND_WRITTEN });
  const before = yield* findCiDrift(root);
  deepStrictEqual(relativeFiles(root, before, "setup"), [
    "/.github/workflows/cache.yml",
    "/.github/workflows/verify-renovate.yml",
    "/.github/workflows/verify.yml",
  ]);
  yield* syncCi(root).pipe(Effect.orDie);
  const after = yield* findCiDrift(root);
  deepStrictEqual(after, []);
});

/**
 * Checks that files pinning the shared actions to different commits are reported for their ref.
 * @hime5 msch.test.find-drift.reports-different-refs
 */
const reportsFilesPinnedToDifferentRefs = Effect.gen(function* reportsRefs() {
  const root = yield* directoryWith({
    ".github/workflows/cache.yml": CACHE_WORKFLOW_SOURCE,
    ".github/workflows/verify.yml": TWO_REFS,
  });
  const drift = yield* findCiDrift(root);
  deepStrictEqual(relativeFiles(root, drift, "ref"), [
    "/.github/workflows/cache.yml",
    "/.github/workflows/verify.yml",
  ]);
});

/**
 * Checks that a repository without workflows has no drift.
 * @hime5 msch.test.find-drift.reports-nothing-without-ci
 */
const reportsNothingWithoutCi = Effect.gen(function* reportsNothing() {
  const root = yield* directoryWith({ "README.md": "# none\n" });
  const drift = yield* findCiDrift(root);
  deepStrictEqual(drift, []);
});

/**
 * Checks that workflows whose jobs never run vp have no drift.
 * @hime5 msch.test.find-drift.reports-nothing-without-vp
 */
const reportsNothingWhenNoJobRunsVp = Effect.gen(function* reportsNoVp() {
  const root = yield* directoryWith({
    ".github/workflows/hello.yml": lines(
      "jobs:",
      "  hello:",
      "    steps:",
      "      - run: echo hello",
    ),
  });
  const drift = yield* findCiDrift(root);
  deepStrictEqual(drift, []);
});

/**
 * Checks that the repository hosting the shared actions is left alone both before and after a sync.
 * @hime5 msch.test.find-drift.reports-nothing-in-host
 */
const reportsNothingInTheHost = Effect.gen(function* reportsNothingInHost() {
  const root = yield* directoryWith({
    ".github/workflows/maintain-caches.yml": lines("on:", "  workflow_call:"),
    ".github/workflows/verify.yml": HAND_WRITTEN,
  });
  const drift = yield* findCiDrift(root);
  deepStrictEqual(drift, []);
  yield* syncCi(root).pipe(Effect.orDie);
  const after = yield* findCiDrift(root);
  deepStrictEqual(after, []);
});

layer(fixtureLayer)("msch ci drift", (it) => {
  it.effect("reports nothing in a repository without workflows", () => reportsNothingWithoutCi);

  it.effect("reports nothing when no job runs vp", () => reportsNothingWhenNoJobRunsVp);

  it.effect(
    "reports what msch ci would change and nothing after it ran",
    () => reportsWhatVpaCiWouldChange,
  );

  it.effect(
    "leaves the repository that hosts the shared actions alone",
    () => reportsNothingInTheHost,
  );

  it.effect(
    "reports files pinned to different refs of the shared actions",
    () => reportsFilesPinnedToDifferentRefs,
  );
});
