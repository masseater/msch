import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import {
  fixtureLayer as repoFixtureLayer,
  gitRepositoryWith,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, FileSystem, Layer, Option, Path, String as Str, pipe } from "effect";

import { GivenPinnedFiles } from "./pinned-catalog.ts";
import {
  CACHE_WORKFLOW_SOURCE,
  REGISTRY_ACCESS,
  SETUP_ACTION,
  ACTIONS_REF,
  actionPath,
  workflowPath,
} from "./shared-actions.ts";
import { findCiDrift, syncCi } from "./sync-ci.ts";

/** @hime5 msch.test.apply-template.fixture-layer */
const fixtureLayer = Layer.mergeAll(
  repoFixtureLayer,
  nodeServicesLayer,
  Layer.succeed(GivenPinnedFiles, Option.some([])),
);

const directoryWith = gitRepositoryWith;

const lines = (...rows: readonly string[]): string => `${Arr.join(rows, "\n")}\n`;

/** @hime5 msch.test.apply-template.setup */
const SETUP = `${SETUP_ACTION}@${ACTIONS_REF}`;

const current = (name: string): string => `${actionPath(name)}@${ACTIONS_REF}`;

/** @hime5 msch.test.apply-template.local-setup */
const LOCAL_SETUP = lines(
  "name: setup",
  "runs:",
  "  using: composite",
  "  steps:",
  `    - uses: ${SETUP}`,
);

/** @hime5 msch.test.apply-template.verify */
const VERIFY = lines(
  "name: verify",
  "on:",
  "  pull_request:",
  "jobs:",
  "  verify:",
  "    runs-on: ubuntu-latest",
  "    steps:",
  "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1",
  "      - uses: $/.github/actions/setup",
  "      - run: vp run verify",
);

const prTitleJob = (pin: (name: string) => string): readonly string[] => [
  "  pr-title:",
  "    runs-on: ubuntu-latest",
  "    permissions:",
  "      contents: read",
  "      pull-requests: read",
  "    steps:",
  "      - id: lockfile",
  "        if: github.event_name == 'pull_request'",
  `        uses: ${pin("pr-changed")}`,
  "        with:",
  "          file: pnpm-lock.yaml",
  `          github-token: \${{ github.token }}`,
  "      - if: github.event_name == 'pull_request'",
  "        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1",
  "        with:",
  "          persist-credentials: false",
  "      - if: github.event_name == 'pull_request'",
  "        uses: $/.github/actions/setup",
  "        with:",
  `          cache: \${{ steps.lockfile.outputs.changed != 'true' }}`,
  "      - if: github.event_name == 'pull_request'",
  "        env:",
  `          TITLE: \${{ github.event.pull_request.title }}`,
  `          NUMBER: \${{ github.event.pull_request.number }}`,
  '        run: vp exec msch --message "$TITLE (#$NUMBER)"',
];

/** @hime5 msch.test.apply-template.pr-title-head */
const PR_TITLE_HEAD: readonly string[] = [
  "name: pr-title",
  "",
  "on:",
  "  pull_request:",
  "    types: [opened, synchronize, reopened, ready_for_review, edited]",
  "  workflow_dispatch:",
  "",
  "permissions: {}",
  "",
  "env:",
  `  TAKUMI_GUARD_TOKEN: \${{ secrets.TAKUMI_GUARD_TOKEN }}`,
  "",
];

const workflowUse = (file: string): string => `${workflowPath(file)}@${ACTIONS_REF}`;

/** @hime5 msch.test.apply-template.konomi-pr-title */
const KONOMI_PR_TITLE = lines(
  ...PR_TITLE_HEAD,
  "concurrency:",
  `  group: \${{ github.workflow }}-\${{ github.event.pull_request.number || github.ref }}`,
  "  cancel-in-progress: true",
  "",
  "jobs:",
  ...prTitleJob(current),
);

/** @hime5 msch.test.apply-template.konomi-release */
const KONOMI_RELEASE = lines(
  "name: release",
  "",
  "on:",
  "  push:",
  "    branches: [main]",
  "  pull_request:",
  "    types: [auto_merge_enabled]",
  "  workflow_dispatch:",
  "",
  "permissions: {}",
  "",
  "concurrency:",
  `  group: \${{ github.workflow }}-\${{ github.event_name == 'push' || github.event_name == 'workflow_dispatch' }}`,
  "  cancel-in-progress: true",
  "",
  "jobs:",
  "  wake:",
  "    if: github.event_name == 'pull_request'",
  "    runs-on: ubuntu-latest",
  "    permissions:",
  "      actions: write",
  "    steps:",
  "      - env:",
  `          GH_TOKEN: \${{ github.token }}`,
  `          DEFAULT_BRANCH: \${{ github.event.repository.default_branch }}`,
  '        run: gh workflow run release.yml --repo "$GITHUB_REPOSITORY" --ref "$DEFAULT_BRANCH"',
  "",
  "  update:",
  "    if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'",
  "    runs-on: ubuntu-latest",
  "    permissions:",
  "      contents: read",
  "      id-token: write",
  "    steps:",
  `      - uses: ${current("release")}`,
  "",
  "  finished:",
  "    needs: [update]",
  "    if: always()",
  "    permissions:",
  "      actions: read",
  "      contents: read",
  `    uses: ${workflowUse("finished.yml")}`,
);

const callerWithInputs = (...inputs: readonly string[]): string =>
  lines(
    "name: pr-title",
    "",
    "on:",
    "  pull_request:",
    "    types: [opened, synchronize, reopened, edited]",
    "",
    "permissions: {}",
    "",
    "jobs:",
    "  pr-title:",
    `    uses: ${workflowUse("pr-title.yml")}`,
    ...inputs,
  );

/** @hime5 msch.test.apply-template.expected-pr-title */
const EXPECTED_PR_TITLE = callerWithInputs();

/** @hime5 msch.test.apply-template.expected-release */
const EXPECTED_RELEASE = lines(
  "name: release",
  "",
  "on:",
  "  workflow_dispatch:",
  "",
  "permissions: {}",
  "",
  "jobs:",
  "  release:",
  "    permissions:",
  "      actions: write",
  "      contents: read",
  "      id-token: write",
  `    uses: ${workflowUse("release.yml")}`,
  "    secrets:",
  `      TAKUMI_GUARD_TOKEN: ${REGISTRY_ACCESS}`,
);

/** @hime5 msch.test.apply-template.konomi */
const KONOMI = {
  ".github/actions/setup/action.yml": LOCAL_SETUP,
  ".github/workflows/cache.yml": CACHE_WORKFLOW_SOURCE,
  ".github/workflows/pr-title.yml": KONOMI_PR_TITLE,
  ".github/workflows/release.yml": KONOMI_RELEASE,
  ".github/workflows/verify.yml": VERIFY,
};

const driftOf = (
  root: string,
  drift: readonly { readonly file: string; readonly reason: string }[],
): readonly string[] =>
  Arr.sort(
    pipe(
      drift,
      Arr.map(({ file, reason }) => `${pipe(file, Str.slice(root.length))} ${reason}`),
    ),
    Str.Order,
  );

/** @hime5 msch.test.apply-template.reports-drift-of-konomi */
const reportsTheDriftOfKonomi = Effect.gen(function* reportsKonomi() {
  const root = yield* directoryWith(KONOMI);
  const drift = yield* findCiDrift(root);
  deepStrictEqual(driftOf(root, drift), [
    "/.github/workflows/pr-title.yml setup",
    "/.github/workflows/pr-title.yml workflow",
    "/.github/workflows/release.yml setup",
    "/.github/workflows/release.yml workflow",
    "/.github/workflows/verify-renovate.yml setup",
    "/.github/workflows/verify.yml setup",
  ]);
});

/** @hime5 msch.test.apply-template.brings-konomi-back */
const bringsKonomiBackToTheTemplate = Effect.gen(function* bringsKonomiBack() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* directoryWith(KONOMI);
  yield* syncCi(root).pipe(Effect.orDie);
  const read = (file: string): Effect.Effect<string> =>
    fs.readFileString(path.join(root, file)).pipe(Effect.orDie);
  const prTitle = yield* read(".github/workflows/pr-title.yml");
  const release = yield* read(".github/workflows/release.yml");
  const after = yield* findCiDrift(root);
  deepStrictEqual({ prTitle, release }, { prTitle: EXPECTED_PR_TITLE, release: EXPECTED_RELEASE });
  deepStrictEqual(after, []);
});

/** @hime5 msch.test.apply-template.drops-unserved-inputs */
const dropsTheInputsTheSharedWorkflowLost = Effect.gen(function* dropsTheInputs() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const own = callerWithInputs("    with:", "      full-check: true");
  const root = yield* directoryWith({ ...KONOMI, ".github/workflows/pr-title.yml": own });
  yield* syncCi(root).pipe(Effect.orDie);
  const prTitle = yield* fs
    .readFileString(path.join(root, ".github/workflows/pr-title.yml"))
    .pipe(Effect.orDie);
  deepStrictEqual(prTitle, EXPECTED_PR_TITLE);
});

/** @hime5 msch.test.apply-template.leaves-workflow-without-shared-setup */
const leavesTheWorkflowAloneWithoutTheSharedSetup = Effect.gen(function* leavesTheWorkflowAlone() {
  const root = yield* directoryWith({
    ".github/workflows/release.yml": KONOMI_RELEASE,
  });
  const drift = yield* findCiDrift(root);
  deepStrictEqual(driftOf(root, drift), ["/.github/workflows/release.yml setup"]);
});

layer(fixtureLayer)("msch ci template workflows", (it) => {
  it.effect(
    "reports the template workflows of konomi that drifted from the template",
    () => reportsTheDriftOfKonomi,
  );

  it.effect(
    "brings the template workflows of konomi back to the template",
    () => bringsKonomiBackToTheTemplate,
  );

  it.effect(
    "drops the inputs that the shared pr-title workflow no longer takes",
    () => dropsTheInputsTheSharedWorkflowLost,
  );

  it.effect(
    "leaves the template workflows alone in a repository without the shared setup",
    () => leavesTheWorkflowAloneWithoutTheSharedSetup,
  );
});
