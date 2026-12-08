import { layer } from "@effect/vitest";
import { assertFalse, assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import type { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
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
import { directoryWith, fixtureLayer, lines } from "./workflow-fixture.test.support.ts";
import type { FixtureServices } from "./workflow-fixture.test.support.ts";

/** @hime5 msch.test.sync-ci.split-around-two-setups Pieces a workflow splits into when it holds the shared setup exactly twice. */
const SPLIT_AROUND_TWO_SETUPS = 3;

/** @hime5 msch.test.sync-ci.split-around-one-native Pieces a workflow splits into when it turns native packages on exactly once. */
const SPLIT_AROUND_ONE_NATIVE = 2;

/** @hime5 msch.test.sync-ci.setup Reference to the shared setup action at the current commit that rewrites must produce. */
const SETUP = `${SETUP_ACTION}@${ACTIONS_REF}`;

/** @hime5 msch.test.sync-ci.old-ref Outdated commit of the shared actions that a rewrite must replace. */
const OLD_REF = "9d0fe8a13d313a1110407250085e8ddb0d7e3e13";

/** @hime5 msch.test.sync-ci.no-local-setups Repository without local setup wrappers. */
const NONE: ReadonlySet<string> = new Set();

/** @hime5 msch.test.sync-ci.local-setups Repository whose local setup wrapper action is named setup. */
const LOCAL: ReadonlySet<string> = new Set(["setup"]);

/** @hime5 msch.test.sync-ci.hand-written Job that installs vp and caches by hand, with a comment and an outdated shared action to keep or update. */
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

const stableWhenRepeated = (): void => {
  const once = rewriteDocument({ source: HAND_WRITTEN, localSetups: NONE }).source;
  strictEqual(rewriteDocument({ source: once, localSetups: NONE }).source, once);
};

/** @hime5 msch.test.sync-ci.wrapper Composite action that wraps setup-vp and declares inputs the shared setup also takes. */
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

/** @hime5 msch.test.sync-ci.jobs Workflow with a job running vp bare, one using a local wrapper and one not running vp. */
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

/** @hime5 msch.test.sync-ci.cache-workflow Existing scheduled cache workflow with outdated actions that the sync must rewrite. */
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

interface Repository {
  readonly root: string;
  readonly read: (file: string) => Effect.Effect<string, never, FileSystem.FileSystem>;
}

const repositoryWith = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<Repository, never, FixtureServices | RepositoryFiles | Stdio.Stdio> =>
  Effect.gen(function* inRepository() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* directoryWith(files);
    yield* syncCi(root).pipe(Effect.orDie);
    const read = (file: string): Effect.Effect<string, never, FileSystem.FileSystem> =>
      fs.readFileString(path.join(root, file)).pipe(Effect.orDie);
    return { root, read };
  });

/** @hime5 msch.test.sync-ci.creates-the-cache-workflow Checks that syncing creates the cache workflow and adds the shared setup to verify. */
const createsTheCacheWorkflow = Effect.gen(function* createsTheCacheWorkflow() {
  const { read } = yield* repositoryWith({
    ".github/workflows/verify.yml": JOBS,
  });
  const cache = yield* read(".github/workflows/cache.yml");
  const verify = yield* read(".github/workflows/verify.yml");
  strictEqual(cache, CACHE_WORKFLOW_SOURCE);
  assertTrue(Str.includes(SETUP)(verify));
});

/** @hime5 msch.test.sync-ci.adds-the-call-to-the-cache-workflow Checks that an existing cache workflow gets the call to the shared maintenance workflow and loses its old jobs. */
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

/** @hime5 msch.test.sync-ci.finds-local-wrappers Checks that a local action found elsewhere in the repository counts as a wrapper of the shared setup. */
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

/** @hime5 msch.test.sync-ci.native-wrapper Composite action that wraps setup-vp and installs native packages unless told otherwise. */
const NATIVE_WRAPPER = Str.replace("  tools:", "  native:\n    default: 'true'\n  tools:")(WRAPPER);

const takesTheDefaultsOfTheWrapper = (): void => {
  const { source } = rewriteDocument({
    source: JOBS,
    localSetups: LOCAL,
    setupDefaults: new Map([["setup", new Map([["native", '"true"']])]]),
  });
  strictEqual(pipe(source, Str.split('native: "true"')).length, SPLIT_AROUND_ONE_NATIVE);
};

/** @hime5 msch.test.sync-ci.reads-the-defaults-of-a-wrapper Checks that the defaults of a local wrapper are read from its action file. */
const readsTheDefaultsOfAWrapper = Effect.gen(function* readsTheDefaultsOfAWrapper() {
  const { read } = yield* repositoryWith({
    ".github/actions/setup/action.yml": NATIVE_WRAPPER,
    ".github/workflows/verify.yml": JOBS,
  });
  const verify = yield* read(".github/workflows/verify.yml");
  strictEqual(pipe(verify, Str.split('native: "true"')).length, SPLIT_AROUND_ONE_NATIVE);
});

layer(fixtureLayer)("msch ci", (it) => {
  it.effect("puts the shared setup where the hand-written caches were", () =>
    Effect.sync(replacesHandWrittenCaches),
  );

  it.effect("changes nothing the second time", () => Effect.sync(stableWhenRepeated));

  it.effect("forwards the inputs of a wrapper action that the shared setup also has", () =>
    Effect.sync(forwardsMatchingInputsOfAWrapper),
  );

  it.effect("keeps the input defaults of the local wrapper it replaces", () =>
    Effect.sync(takesTheDefaultsOfTheWrapper),
  );

  it.effect(
    "reads the input defaults from the local wrapper's action file",
    () => readsTheDefaultsOfAWrapper,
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
