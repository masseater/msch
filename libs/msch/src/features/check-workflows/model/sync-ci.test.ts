import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertFalse, assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { Effect, FileSystem, Path, String as Str, pipe } from "effect";
import type { Stdio } from "effect";

import { rewriteDocument } from "./rewrite-document.ts";
import {
  CACHE_WORKFLOW_SOURCE,
  MAINTAIN_WORKFLOW,
  SETUP_ACTION,
  ACTIONS_REF,
  actionPath,
} from "./shared-actions.ts";
import { syncCi } from "./sync-ci.ts";
import { directoryWith, lines } from "./workflow-fixture.test.support.ts";
import type { FixtureServices } from "./workflow-fixture.test.support.ts";

/**
 * Pieces a workflow splits into when it holds the shared setup exactly twice.
 * @hime5 msch.test.sync-ci.split-around-two-setups
 */
const SPLIT_AROUND_TWO_SETUPS = 3;

/**
 * Reference to the shared setup action at the current commit that rewrites must produce.
 * @hime5 msch.test.sync-ci.setup
 */
const SETUP = `${SETUP_ACTION}@${ACTIONS_REF}`;

/**
 * Outdated commit of the shared actions that a rewrite must replace.
 * @hime5 msch.test.sync-ci.old-ref
 */
const OLD_REF = "9d0fe8a13d313a1110407250085e8ddb0d7e3e13";

/**
 * Repository without local setup wrappers.
 * @hime5 msch.test.sync-ci.no-local-setups
 */
const NONE: ReadonlySet<string> = new Set();

/**
 * Repository whose local setup wrapper action is named setup.
 * @hime5 msch.test.sync-ci.local-setups
 */
const LOCAL: ReadonlySet<string> = new Set(["setup"]);

/**
 * Job that installs vp and caches by hand, with a comment and an outdated shared action to keep or
 * update.
 * @hime5 msch.test.sync-ci.hand-written
 */
const HAND_WRITTEN = lines(
  "jobs:",
  "  verify:",
  "    runs-on: ubuntu-latest",
  "    steps:",
  "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1",
  "      - uses: actions/cache/restore@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6.1.0",
  "        with:",
  "          path: ~/.cache/pnpm/v12",
  `          key: pnpm-metadata-\${{ github.run_id }}`,
  "      # keep this comment",
  "      - uses: voidzero-dev/setup-vp@cab1ab9eaff52d4857875f4f2c016e36af8f2c76 # v1.22.0",
  "        with:",
  "          cache: true",
  "      - uses: actions/cache@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6.1.0",
  "        with:",
  "          path: ~/.cache/vpa/tools",
  `          key: vpa-tools-\${{ hashFiles('vpa-lock.json') }}`,
  "      - uses: actions/cache@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6.1.0",
  "        with:",
  "          path: node_modules/.vite/task-cache",
  "          key: vite-task-1",
  `      - uses: ${actionPath("autofix")}@${OLD_REF}`,
  "        with:",
  `          github-token: \${{ github.token }}`,
  "    if: >-",
  "      a && b",
);

/**
 * Checks that hand-written caches and setup-vp give way to the shared setup while comments and
 * other steps stay.
 */
const replacesHandWrittenCaches = (): void => {
  const { source, includesSetup } = rewriteDocument({ source: HAND_WRITTEN, localSetups: NONE });
  assertTrue(includesSetup);
  deepStrictEqual(
    source,
    lines(
      "jobs:",
      "  verify:",
      "    runs-on: ubuntu-latest",
      "    steps:",
      "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1",
      `      - uses: ${SETUP}`,
      "        with:",
      '          cache: "true"',
      '          save: "false"',
      '          session-path: "true"',
      '          native: "false"',
      '          tools: ""',
      '          rust-cache: "false"',
      '          sccache: "false"',
      '          telemetry: "false"',
      "      # keep this comment",
      "      - uses: actions/cache@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6.1.0",
      "        with:",
      "          path: node_modules/.vite/task-cache",
      "          key: vite-task-1",
      `      - uses: ${actionPath("autofix")}@${ACTIONS_REF}`,
      "    if: >-",
      "      a && b",
    ),
  );
};

/** Checks that rewriting an already rewritten workflow changes nothing. */
const stableWhenRepeated = (): void => {
  const once = rewriteDocument({ source: HAND_WRITTEN, localSetups: NONE }).source;
  strictEqual(rewriteDocument({ source: once, localSetups: NONE }).source, once);
};

/**
 * Composite action that wraps setup-vp and declares inputs the shared setup also takes.
 * @hime5 msch.test.sync-ci.wrapper
 */
const WRAPPER = lines(
  "inputs:",
  "  cache:",
  "    default: 'true'",
  "  tools:",
  "    default: ''",
  "runs:",
  "  using: composite",
  "  steps:",
  "    - shell: bash",
  "      run: echo first",
  "    - uses: voidzero-dev/setup-vp@cab1ab9eaff52d4857875f4f2c016e36af8f2c76 # v1.22.0",
  "    - shell: bash",
  "      run: vp install --frozen-lockfile",
  "    - shell: bash",
  "      run: echo last",
);

/** Checks that a wrapper action passes its own matching inputs on to the shared setup. */
const forwardsMatchingInputsOfAWrapper = (): void => {
  const { source, includesSetup } = rewriteDocument({ source: WRAPPER, localSetups: NONE });
  assertTrue(includesSetup);
  deepStrictEqual(
    source,
    lines(
      "inputs:",
      "  cache:",
      "    default: 'true'",
      "  tools:",
      "    default: ''",
      "runs:",
      "  using: composite",
      "  steps:",
      "    - shell: bash",
      "      run: echo first",
      `    - uses: ${SETUP}`,
      "      with:",
      `        cache: \${{ inputs.cache }}`,
      '        save: "false"',
      '        session-path: "true"',
      '        native: "false"',
      `        tools: \${{ inputs.tools }}`,
      '        rust-cache: "false"',
      '        sccache: "false"',
      '        telemetry: "false"',
      "    - shell: bash",
      "      run: echo last",
    ),
  );
};

/**
 * Workflow with a job running vp bare, one using a local wrapper and one not running vp.
 * @hime5 msch.test.sync-ci.jobs
 */
const JOBS = lines(
  "jobs:",
  "  bare:",
  "    steps:",
  "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
  "      - run: vp run build",
  "  wrapped:",
  "    steps:",
  "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
  "      - uses: $/.github/actions/setup",
  "      - run: vp run build",
  "  other:",
  "    steps:",
  "      - run: echo hello",
);

/**
 * Checks that the shared setup goes only into jobs that run vp, replacing the local wrapper call.
 */
const addsSetupOnlyWhereVpRuns = (): void => {
  const { source } = rewriteDocument({ source: JOBS, localSetups: LOCAL });
  deepStrictEqual(
    source,
    lines(
      "jobs:",
      "  bare:",
      "    steps:",
      "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
      `      - uses: ${SETUP}`,
      "        with:",
      '          cache: "true"',
      '          save: "false"',
      '          session-path: "true"',
      '          native: "false"',
      '          tools: ""',
      '          rust-cache: "false"',
      '          sccache: "false"',
      '          telemetry: "false"',
      "      - run: vp run build",
      "  wrapped:",
      "    steps:",
      "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
      `      - uses: ${SETUP}`,
      "        with:",
      '          cache: "true"',
      '          save: "false"',
      '          session-path: "true"',
      '          native: "false"',
      '          tools: ""',
      '          rust-cache: "false"',
      '          sccache: "false"',
      '          telemetry: "false"',
      "      - run: vp run build",
      "  other:",
      "    steps:",
      "      - run: echo hello",
    ),
  );
};

/**
 * Existing scheduled cache workflow with outdated actions that the sync must rewrite.
 * @hime5 msch.test.sync-ci.cache-workflow
 */
const CACHE_WORKFLOW = lines(
  "name: cache",
  "on:",
  "  schedule:",
  '    - cron: "47 * * * *"',
  "jobs:",
  "  cache:",
  "    runs-on: ubuntu-latest",
  "    steps:",
  `      - uses: ${actionPath("setup")}@${OLD_REF}`,
  "  ci-telemetry:",
  "    needs: [cache]",
  "    steps:",
  `      - uses: ${actionPath("ci-telemetry")}@${OLD_REF}`,
);

/** Fixture repository after syncing, with a reader for its files. */
interface Repository {
  readonly root: string;
  readonly read: (file: string) => Effect.Effect<string, never, FileSystem.FileSystem>;
}

/** Creates a repository with the given files and runs the CI sync on it. */
const repositoryWith = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<Repository, never, FixtureServices | Stdio.Stdio> =>
  Effect.gen(function* inRepository() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* directoryWith(files);
    yield* syncCi(root).pipe(Effect.orDie);
    const read = (file: string): Effect.Effect<string, never, FileSystem.FileSystem> =>
      fs.readFileString(path.join(root, file)).pipe(Effect.orDie);
    return { root, read };
  });

/**
 * Checks that syncing creates the cache workflow and adds the shared setup to verify.
 * @hime5 msch.test.sync-ci.creates-the-cache-workflow
 */
const createsTheCacheWorkflow = Effect.gen(function* createsTheCacheWorkflow() {
  const { read } = yield* repositoryWith({
    ".github/workflows/verify.yml": JOBS,
  });
  const cache = yield* read(".github/workflows/cache.yml");
  const verify = yield* read(".github/workflows/verify.yml");
  strictEqual(cache, CACHE_WORKFLOW_SOURCE);
  assertTrue(Str.includes(SETUP)(verify));
});

/**
 * Checks that an existing cache workflow gets the call to the shared maintenance workflow and loses
 * its old jobs.
 * @hime5 msch.test.sync-ci.adds-the-call-to-the-cache-workflow
 */
const addsTheCallToTheCacheWorkflow = Effect.gen(function* addsTheCallToTheCacheWorkflow() {
  const { read } = yield* repositoryWith({
    ".github/workflows/cache.yml": CACHE_WORKFLOW,
  });
  const source = yield* read(".github/workflows/cache.yml");
  assertTrue(Str.includes(`uses: ${MAINTAIN_WORKFLOW}@${ACTIONS_REF}`)(source));
  assertTrue(Str.includes("needs: [cache]\n    if: always() &&")(source));
  assertFalse(Str.includes("ci-telemetry")(source));
  assertFalse(Str.includes(OLD_REF)(source));
});

/**
 * Checks that a local action found elsewhere in the repository counts as a wrapper of the shared
 * setup.
 * @hime5 msch.test.sync-ci.finds-local-wrappers
 */
const findsLocalWrappersAcrossTheRepository = Effect.gen(function* findsLocalWrappers() {
  const { read } = yield* repositoryWith({
    ".github/actions/setup/action.yml": WRAPPER,
    ".github/workflows/verify.yml": JOBS,
  });
  const verify = yield* read(".github/workflows/verify.yml");
  strictEqual(
    pipe(verify, Str.split(SETUP)).length,
    SPLIT_AROUND_TWO_SETUPS,
    "the job with no setup gets one and the call of the wrapper becomes the shared setup",
  );
});

layer(fixtureLayer)("msch ci", (it) => {
  it.effect("puts the shared setup where the hand-written caches were", () =>
    Effect.sync(replacesHandWrittenCaches),
  );

  it.effect("changes nothing the second time", () => Effect.sync(stableWhenRepeated));

  it.effect("forwards the inputs of a wrapper action that the shared setup also has", () =>
    Effect.sync(forwardsMatchingInputsOfAWrapper),
  );

  it.effect("adds the setup only to jobs that run vp and have none", () =>
    Effect.sync(addsSetupOnlyWhereVpRuns),
  );

  it.effect("creates the cache workflow that calls the shared one", () => createsTheCacheWorkflow);

  it.effect("adds the call to an existing cache workflow", () => addsTheCallToTheCacheWorkflow);

  it.effect(
    "counts a local action that holds the shared setup",
    () => findsLocalWrappersAcrossTheRepository,
  );
});
