import { layer } from "@effect/vitest";
import { assertFalse, assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import {
  fixtureLayer as repoFixtureLayer,
  gitRepositoryWith,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, FileSystem, Layer, Option, Path, String as Str, pipe } from "effect";

import { GivenPinnedFiles } from "./pinned-catalog.ts";
import { rewriterWith } from "./rewrite-jobs/index.ts";
import type { Source } from "./rewrite-jobs/index.ts";
import {
  CACHE_WORKFLOW_SOURCE,
  MAINTAIN_WORKFLOW,
  SETUP_ACTION,
  ACTIONS_REF,
  actionPath,
  workflowPath,
} from "./shared-actions.ts";
import { syncCi } from "./sync-ci.ts";

/** @hime5 msch.test.sync-ci.fixture-layer */
const fixtureLayer = Layer.mergeAll(
  repoFixtureLayer,
  nodeServicesLayer,
  Layer.succeed(GivenPinnedFiles, Option.some([])),
);

const lines = (...rows: readonly string[]): string => `${Arr.join(rows, "\n")}\n`;

/** @hime5 msch.test.sync-ci.rewritten-workflow */
interface RewrittenWorkflow {
  readonly source: string;
  readonly includesSetup: boolean;
}

const rewrittenWorkflow = (source: string, actions: readonly Source[] = []): RewrittenWorkflow => {
  const found = rewriterWith(actions).rewritten([{ file: "verify.yml", name: "verify", source }]);
  return {
    source: pipe(
      found,
      Arr.map(({ rewritten }) => rewritten.source),
      Arr.join(""),
    ),
    includesSetup: pipe(
      found,
      Arr.every(({ rewritten }) => rewritten.includesSetup),
    ),
  };
};

const setupAction = (source: string): Source => ({
  file: ".github/actions/setup/action.yml",
  name: "setup",
  source,
});

/** @hime5 msch.test.sync-ci.split-around-two-setups */
const SPLIT_AROUND_TWO_SETUPS = 3;

/** @hime5 msch.test.sync-ci.split-around-one-native */
const SPLIT_AROUND_ONE_NATIVE = 2;

/** @hime5 msch.test.sync-ci.setup */
const SETUP = `${SETUP_ACTION}@${ACTIONS_REF}`;

/** @hime5 msch.test.sync-ci.old-ref */
const OLD_REF = "9d0fe8a13d313a1110407250085e8ddb0d7e3e13";

/** @hime5 msch.test.sync-ci.hand-written */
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
  const { source, includesSetup } = rewrittenWorkflow(HAND_WRITTEN);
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
      '          toolchain: "none"',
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
  const once = rewrittenWorkflow(HAND_WRITTEN).source;
  strictEqual(rewrittenWorkflow(once).source, once);
};

/** @hime5 msch.test.sync-ci.wrapper */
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
  const { source, includesSetup } = rewrittenWorkflow(WRAPPER);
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
      '        toolchain: "none"',
      "    - shell: bash",
      "      run: echo last",
    ),
  );
};

/** @hime5 msch.test.sync-ci.jobs */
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
  const { source } = rewrittenWorkflow(JOBS, [setupAction(WRAPPER)]);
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
      '          toolchain: "none"',
      "      - run: vp run build",
      "  wrapped:",
      "    steps:",
      "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
      `      - uses: ${SETUP}`,
      "        with:",
      '          cache: "true"',
      '          toolchain: "none"',
      "      - run: vp run build",
      "  other:",
      "    steps:",
      "      - run: echo hello",
    ),
  );
};

/** @hime5 msch.test.sync-ci.cache-workflow */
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
  "  finished:",
  "    needs: [cache]",
  "    if: always()",
  `    uses: ${workflowPath("finished.yml")}@${OLD_REF}`,
);

const repositoryWith = Effect.fn(function* repositoryWith(files: Readonly<Record<string, string>>) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* gitRepositoryWith(files);
  yield* syncCi(root).pipe(Effect.orDie);
  const read = (file: string): Effect.Effect<string, never, FileSystem.FileSystem> =>
    fs.readFileString(path.join(root, file)).pipe(Effect.orDie);
  return { root, read };
});

/** @hime5 msch.test.sync-ci.creates-the-cache-workflow */
const createsTheCacheWorkflow = Effect.gen(function* createsTheCacheWorkflow() {
  const { read } = yield* repositoryWith({
    ".github/workflows/verify.yml": JOBS,
  });
  const cache = yield* read(".github/workflows/cache.yml");
  const verify = yield* read(".github/workflows/verify.yml");
  strictEqual(cache, CACHE_WORKFLOW_SOURCE);
  assertTrue(Str.includes(SETUP)(verify));
});

/** @hime5 msch.test.sync-ci.adds-the-call-to-the-cache-workflow */
const addsTheCallToTheCacheWorkflow = Effect.gen(function* addsTheCallToTheCacheWorkflow() {
  const { read } = yield* repositoryWith({
    ".github/workflows/cache.yml": CACHE_WORKFLOW,
  });
  const source = yield* read(".github/workflows/cache.yml");
  assertTrue(Str.includes(`uses: ${MAINTAIN_WORKFLOW}@${ACTIONS_REF}`)(source));
  assertTrue(Str.includes("needs: [cache]\n    if: always() &&")(source));
  assertTrue(Str.includes("needs: [cache, caches]")(source));
  assertFalse(Str.includes(OLD_REF)(source));
});

/** @hime5 msch.test.sync-ci.cache-workflow-that-verifies */
const CACHE_WORKFLOW_THAT_VERIFIES = lines(
  "name: cache",
  "on:",
  "  schedule:",
  '    - cron: "47 * * * *"',
  "jobs:",
  "  cache:",
  "    runs-on: ubuntu-latest",
  "    steps:",
  `      - uses: ${SETUP}`,
  `      - uses: ${actionPath("verify")}@${ACTIONS_REF}`,
  "  caches:",
  "    needs: [cache]",
  `    uses: ${MAINTAIN_WORKFLOW}@${ACTIONS_REF}`,
  "  finished:",
  "    needs: [cache, caches]",
  "    if: always()",
  `    uses: ${workflowPath("finished.yml")}@${ACTIONS_REF}`,
);

/** @hime5 msch.test.sync-ci.removes-the-verify-job */
const removesTheVerifyJobOfTheCacheWorkflow = Effect.gen(function* removesTheVerifyJob() {
  const file = ".github/workflows/cache.yml";
  const { read } = yield* repositoryWith({ [file]: CACHE_WORKFLOW_THAT_VERIFIES });
  const source = yield* read(file);
  assertTrue(Str.startsWith(CACHE_WORKFLOW_SOURCE)(source));
  assertTrue(Str.includes("needs: [caches]")(source));
  const again = yield* repositoryWith({ [file]: source });
  const second = yield* again.read(file);
  strictEqual(second, source);
});

/** @hime5 msch.test.sync-ci.keeps-other-cache-jobs */
const keepsACacheWorkflowWithAnotherJob = Effect.gen(function* keepsACacheWorkflowWithAnotherJob() {
  const file = ".github/workflows/cache.yml";
  const { read } = yield* repositoryWith({
    [file]: `${CACHE_WORKFLOW_THAT_VERIFIES}  warm:\n    runs-on: ubuntu-latest\n    steps:\n      - run: ./warm.sh\n`,
  });
  const source = yield* read(file);
  assertTrue(Str.includes(actionPath("verify"))(source));
});

/** @hime5 msch.test.sync-ci.finds-local-wrappers */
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

/** @hime5 msch.test.sync-ci.native-wrapper */
const NATIVE_WRAPPER = Str.replace(
  "  tools:",
  "  toolchain:\n    default: 'native'\n  tools:",
)(WRAPPER);

const takesTheDefaultsOfTheWrapper = (): void => {
  const { source } = rewrittenWorkflow(JOBS, [setupAction(NATIVE_WRAPPER)]);
  strictEqual(pipe(source, Str.split('toolchain: "native"')).length, SPLIT_AROUND_ONE_NATIVE);
};

/** @hime5 msch.test.sync-ci.reads-the-defaults-of-a-wrapper */
const readsTheDefaultsOfAWrapper = Effect.gen(function* readsTheDefaultsOfAWrapper() {
  const { read } = yield* repositoryWith({
    ".github/actions/setup/action.yml": NATIVE_WRAPPER,
    ".github/workflows/verify.yml": JOBS,
  });
  const verify = yield* read(".github/workflows/verify.yml");
  strictEqual(pipe(verify, Str.split('toolchain: "native"')).length, SPLIT_AROUND_ONE_NATIVE);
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

  it.effect(
    "counts a local action that holds the shared setup",
    () => findsLocalWrappersAcrossTheRepository,
  );
});

layer(fixtureLayer)("the cache workflow of msch ci", (it) => {
  it.effect("creates the cache workflow that calls the shared one", () => createsTheCacheWorkflow);

  it.effect("adds the call to an existing cache workflow", () => addsTheCallToTheCacheWorkflow);

  it.effect(
    "removes the verify job from the cache workflow, and changes nothing the second time",
    () => removesTheVerifyJobOfTheCacheWorkflow,
  );

  it.effect(
    "leaves a cache workflow that also runs a job of its own",
    () => keepsACacheWorkflowWithAnotherJob,
  );
});
