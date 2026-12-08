import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { Effect, FileSystem, Path, String as Str } from "effect";
import type { Stdio } from "effect";

import { rewriteDocument } from "./rewrite-document.ts";
import {
  SETUP_ACTION,
  ACTIONS_REF,
  DEFAULT_BRANCH_ONLY,
  actionPath,
  workflowPath,
} from "./shared-actions.ts";
import { findCiDrift, syncCi } from "./sync-ci.ts";
import { directoryWith, lines } from "./workflow-fixture.test.support.ts";
import type { FixtureServices } from "./workflow-fixture.test.support.ts";

/**
 * Reference to the shared setup action at the commit msch pins.
 * @hime5 msch.test.shared-copies.setup-reference
 */
const SETUP = `${SETUP_ACTION}@${ACTIONS_REF}`;

/**
 * Outdated commit the fixtures pin shared actions to, which the sync must replace.
 * @hime5 msch.test.shared-copies.old-ref
 */
const OLD_REF = "9d0fe8a13d313a1110407250085e8ddb0d7e3e13";

/**
 * Empty set of local setup actions.
 * @hime5 msch.test.shared-copies.no-local-setups
 */
const NONE: ReadonlySet<string> = new Set();

/**
 * Workflow with its own wake and ci-telemetry jobs that the sync replaces with the shared
 * workflows.
 * @hime5 msch.test.shared-copies.cache-workflow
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
  "  wake:",
  "    needs: [cache]",
  "    if: failure()",
  "    steps:",
  `      - uses: ${actionPath("wake")}@${OLD_REF}`,
  "  ci-telemetry:",
  "    needs: [cache, wake]",
  "    steps:",
  `      - uses: ${actionPath("ci-telemetry")}@${OLD_REF}`,
);

/**
 * Plain verify workflow without shared actions, which needs no rewrite.
 * @hime5 msch.test.shared-copies.plain-jobs
 */
const JOBS = lines(
  "jobs:",
  "  bare:",
  "    steps:",
  "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
  "      - run: vp run build",
);

/** Fixture repository after the sync, with a way to read its files. */
interface Repository {
  readonly root: string;
  readonly read: (file: string) => Effect.Effect<string, never, FileSystem.FileSystem>;
}

/** Creates a repository with the given files and runs the CI sync in it. */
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
 * Workflow that still passes a github-token input to shared actions that no longer take it.
 * @hime5 msch.test.shared-copies.token-inputs
 */
const TOKEN_INPUTS = lines(
  "jobs:",
  "  verify:",
  "    steps:",
  `      - uses: ${actionPath("autofix")}@${OLD_REF}`,
  "        with:",
  `          github-token: \${{ github.token }}`,
  "          task: ci",
  `      - uses: ${actionPath("pr-changed")}@${OLD_REF}`,
  "        with:",
  `          github-token: \${{ github.token }}`,
  "      - run: echo done",
  `      - uses: ${actionPath("latest-verified")}@${OLD_REF}`,
  "        with:",
  `          github-token: \${{ github.token }}`,
);

/** Checks that the rewrite removes the github-token input and repins the actions. */
const dropsTheTokenInput = (): void => {
  const { source } = rewriteDocument({ source: TOKEN_INPUTS, localSetups: NONE });
  deepStrictEqual(
    source,
    lines(
      "jobs:",
      "  verify:",
      "    steps:",
      `      - uses: ${actionPath("autofix")}@${ACTIONS_REF}`,
      "        with:",
      "          task: ci",
      `      - uses: ${actionPath("pr-changed")}@${ACTIONS_REF}`,
      "      - run: echo done",
      `      - uses: ${actionPath("latest-verified")}@${ACTIONS_REF}`,
    ),
  );
};

/**
 * Checks that the wake and telemetry jobs become calls of the cache and finished workflows with no
 * drift left.
 * @hime5 msch.test.shared-copies.replaces-finish-jobs
 */
const replacesTheFinishJobsWithTheFinishedWorkflow = Effect.gen(function* replacesTheFinishJobs() {
  const { root, read } = yield* repositoryWith({
    ".github/workflows/cache.yml": CACHE_WORKFLOW,
    ".github/workflows/verify.yml": JOBS,
  });
  const cache = yield* read(".github/workflows/cache.yml");
  strictEqual(
    cache,
    lines(
      "name: cache",
      "on:",
      "  schedule:",
      '    - cron: "47 * * * *"',
      "jobs:",
      "  cache:",
      "    runs-on: ubuntu-latest",
      "    steps:",
      `      - uses: ${SETUP}`,
      "",
      "  caches:",
      "    needs: [cache]",
      `    if: always() && ${DEFAULT_BRANCH_ONLY}`,
      "    permissions:",
      "      actions: write",
      "      contents: read",
      `    uses: ${workflowPath("maintain-caches.yml")}@${ACTIONS_REF}`,
      "    secrets:",
      `      TAKUMI_GUARD_TOKEN: \${{ secrets.TAKUMI_GUARD_TOKEN }}`,
      "",
      "  finished:",
      "    needs: [cache, caches]",
      "    if: always()",
      "    permissions:",
      "      actions: read",
      "      contents: read",
      `    uses: ${workflowPath("finished.yml")}@${ACTIONS_REF}`,
    ),
  );
  const drift = yield* findCiDrift(root);
  deepStrictEqual(drift, []);
});

/**
 * Local copy of the setup action that wraps the shared one with fixed inputs.
 * @hime5 msch.test.shared-copies.native-wrapper
 */
const NATIVE_WRAPPER = lines(
  "inputs:",
  "  native:",
  "    required: true",
  "    description: apt",
  "runs:",
  "  using: composite",
  "  steps:",
  `    - uses: ${actionPath("setup")}@${OLD_REF}`,
  "      with:",
  '        cache: "true"',
  '        save: "false"',
  '        session-path: "true"',
);

/**
 * Verify workflow that uses the local setup and telemetry copies.
 * @hime5 msch.test.shared-copies.native-verify
 */
const NATIVE_VERIFY = lines(
  "name: verify",
  "jobs:",
  "  verify:",
  "    steps:",
  "      - uses: $/.github/actions/setup",
  "        with:",
  '          native: "true"',
  '          sccache: "true"',
  "      - run: vp run ci",
  "      - if: always()",
  "        uses: $/.github/actions/telemetry-files",
);

/**
 * Publish workflow that still runs the plan with the local setup copy.
 * @hime5 msch.test.shared-copies.old-publish
 */
const OLD_PUBLISH = lines(
  "name: publish",
  "jobs:",
  "  plan:",
  "    steps:",
  "      - uses: $/.github/actions/setup",
  "        with:",
  '          native: "false"',
  "      - run: vp exec msch publish plan",
);

/**
 * Checks that local setup, telemetry and publish copies are replaced by the shared ones, keeping
 * the apt package list.
 * @hime5 msch.test.shared-copies.moves-copies
 */
const movesTheCopiesToTheSharedOnes = Effect.gen(function* movesTheCopies() {
  const { read } = yield* repositoryWith({
    ".github/actions/setup/action.yml": NATIVE_WRAPPER,
    ".github/actions/setup/linux-packages.txt": "ffmpeg\n",
    ".github/workflows/verify.yml": NATIVE_VERIFY,
    ".github/workflows/publish.yml": OLD_PUBLISH,
  });
  const verify = yield* read(".github/workflows/verify.yml");
  const publish = yield* read(".github/workflows/publish.yml");
  const packages = yield* read(".github/linux-packages.txt");
  deepStrictEqual(
    verify,
    lines(
      "name: verify",
      "jobs:",
      "  verify:",
      "    steps:",
      `      - uses: ${SETUP}`,
      "        with:",
      '          cache: "true"',
      '          save: "false"',
      '          session-path: "true"',
      '          native: "true"',
      '          tools: ""',
      '          rust-cache: "false"',
      '          sccache: "true"',
      '          telemetry: "false"',
      "      - run: vp run ci",
      "      - if: always()",
      `        uses: ${actionPath("telemetry-files")}@${ACTIONS_REF}`,
      "        with:",
      '          suffix: ""',
    ),
  );
  assertTrue(Str.includes(`uses: ${workflowPath("publish.yml")}@${ACTIONS_REF}`)(publish));
  strictEqual(packages, "ffmpeg\n");
});

layer(fixtureLayer)("msch ci moves the copies to the shared CI", (it) => {
  it.effect("drops the github-token input that the shared actions no longer take", () =>
    Effect.sync(dropsTheTokenInput),
  );

  it.effect(
    "replaces the ci-telemetry and wake jobs with a call of the finished workflow",
    () => replacesTheFinishJobsWithTheFinishedWorkflow,
  );

  it.effect(
    "moves the copies of setup, telemetry-files and publish to the shared ones",
    () => movesTheCopiesToTheSharedOnes,
  );
});
