import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import {
  fixtureLayer as repoFixtureLayer,
  gitRepositoryWith,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, FileSystem, Layer, Path, String as Str, pipe } from "effect";

import {
  CACHE_WORKFLOW_SOURCE,
  SETUP_ACTION,
  ACTIONS_REF,
  actionPath,
  workflowPath,
} from "./shared-actions.ts";
import { findCiDrift, syncCi } from "./sync-ci.ts";

/** @hime5 msch.test.apply-template.fixture-layer */
const fixtureLayer = Layer.merge(repoFixtureLayer, nodeServicesLayer);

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

const upToDateJob = (pin: (name: string) => string): readonly string[] => [
  "  up-to-date:",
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

/** @hime5 msch.test.apply-template.up-to-date-head */
const UP_TO_DATE_HEAD: readonly string[] = [
  "name: up-to-date",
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

/** @hime5 msch.test.apply-template.konomi-up-to-date */
const KONOMI_UP_TO_DATE = lines(
  ...UP_TO_DATE_HEAD,
  "concurrency:",
  `  group: \${{ github.workflow }}-\${{ github.event.pull_request.number || github.ref }}`,
  "  cancel-in-progress: true",
  "",
  "jobs:",
  ...upToDateJob(current),
);

/** @hime5 msch.test.apply-template.konomi-update-branches */
const KONOMI_UPDATE_BRANCHES = lines(
  "name: update-branches",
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
  '        run: gh workflow run update-branches.yml --repo "$GITHUB_REPOSITORY" --ref "$DEFAULT_BRANCH"',
  "",
  "  update:",
  "    if: github.event_name == 'push' || github.event_name == 'workflow_dispatch'",
  "    runs-on: ubuntu-latest",
  "    permissions:",
  "      contents: read",
  "      id-token: write",
  "    steps:",
  `      - uses: ${current("update-branches")}`,
  "",
  "  ci-telemetry:",
  "    needs: [update]",
  "    if: always() && needs.update.result != 'skipped'",
  "    runs-on: ubuntu-latest",
  "    permissions:",
  "      actions: read",
  "      contents: read",
  "      id-token: write",
  "    steps:",
  `      - uses: ${current("ci-telemetry")}`,
  "        with:",
  `          github-token: \${{ github.token }}`,
);

const workflowUse = (file: string): string => `${workflowPath(file)}@${ACTIONS_REF}`;

const upToDateCaller = (fullCheck: boolean): string =>
  lines(
    "name: up-to-date",
    "",
    "on:",
    "  pull_request:",
    "    types: [opened, synchronize, reopened, ready_for_review, edited]",
    "  workflow_dispatch:",
    "",
    "permissions: {}",
    "",
    "jobs:",
    "  up-to-date:",
    "    permissions:",
    "      contents: read",
    "      pull-requests: read",
    `    uses: ${workflowUse("up-to-date.yml")}`,
    "    with:",
    `      full-check: ${fullCheck}`,
    "    secrets:",
    `      TAKUMI_GUARD_TOKEN: \${{ secrets.TAKUMI_GUARD_TOKEN }}`,
  );

/** @hime5 msch.test.apply-template.expected-up-to-date */
const EXPECTED_UP_TO_DATE = upToDateCaller(false);

/** @hime5 msch.test.apply-template.expected-update-branches */
const EXPECTED_UPDATE_BRANCHES = lines(
  "name: update-branches",
  "",
  "on:",
  "  workflow_dispatch:",
  "",
  "permissions: {}",
  "",
  "jobs:",
  "  update-branches:",
  "    permissions:",
  "      actions: read",
  "      contents: read",
  "      id-token: write",
  `    uses: ${workflowUse("update-branches.yml")}`,
);

/** @hime5 msch.test.apply-template.konomi */
const KONOMI = {
  ".github/actions/setup/action.yml": LOCAL_SETUP,
  ".github/workflows/cache.yml": CACHE_WORKFLOW_SOURCE,
  ".github/workflows/up-to-date.yml": KONOMI_UP_TO_DATE,
  ".github/workflows/update-branches.yml": KONOMI_UPDATE_BRANCHES,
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
    "/.github/workflows/up-to-date.yml setup",
    "/.github/workflows/up-to-date.yml workflow",
    "/.github/workflows/update-branches.yml setup",
    "/.github/workflows/update-branches.yml workflow",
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
  const upToDate = yield* read(".github/workflows/up-to-date.yml");
  const updateBranches = yield* read(".github/workflows/update-branches.yml");
  const after = yield* findCiDrift(root);
  deepStrictEqual(
    { upToDate, updateBranches },
    { upToDate: EXPECTED_UP_TO_DATE, updateBranches: EXPECTED_UPDATE_BRANCHES },
  );
  deepStrictEqual(after, []);
});

/** @hime5 msch.test.apply-template.keeps-repository-inputs */
const keepsTheInputsTheRepositoryGives = Effect.gen(function* keepsTheInputs() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const own = upToDateCaller(true);
  const root = yield* directoryWith({ ...KONOMI, ".github/workflows/up-to-date.yml": own });
  yield* syncCi(root).pipe(Effect.orDie);
  const upToDate = yield* fs
    .readFileString(path.join(root, ".github/workflows/up-to-date.yml"))
    .pipe(Effect.orDie);
  deepStrictEqual(upToDate, own);
});

/** @hime5 msch.test.apply-template.leaves-queue-without-shared-setup */
const leavesTheQueueAloneWithoutTheSharedSetup = Effect.gen(function* leavesTheQueueAlone() {
  const root = yield* directoryWith({
    ".github/workflows/update-branches.yml": KONOMI_UPDATE_BRANCHES,
  });
  const drift = yield* findCiDrift(root);
  deepStrictEqual(driftOf(root, drift), ["/.github/workflows/update-branches.yml setup"]);
});

layer(fixtureLayer)("msch ci template workflows", (it) => {
  it.effect(
    "reports the queue workflows of konomi that drifted from the template",
    () => reportsTheDriftOfKonomi,
  );

  it.effect(
    "brings the queue workflows of konomi back to the template",
    () => bringsKonomiBackToTheTemplate,
  );

  it.effect(
    "keeps the inputs that the repository gives the shared up-to-date workflow",
    () => keepsTheInputsTheRepositoryGives,
  );

  it.effect(
    "leaves the queue workflows alone in a repository without the shared setup",
    () => leavesTheQueueAloneWithoutTheSharedSetup,
  );
});
