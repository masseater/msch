import { layer } from "@effect/vitest";
import { fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { findingsFor } from "./findings.test.support.ts";

/**
 * Opening of a GitHub Actions expression, kept apart so the template literal does not interpolate
 * it.
 * @hime5 msch.test.policy.expression-start
 */
const EXPRESSION_START = "${{";

/**
 * Rules that keep workflows from naming one workspace.
 * @hime5 msch.test.policy.scale-rules
 */
const SCALE_RULES = ["workflow-package", "workflow-path-filter"];

/**
 * Minimal composite action with no steps.
 * @hime5 msch.test.policy.composite-action
 */
const COMPOSITE = "runs:\n  using: composite\n  steps: []\n";

/** Builds a workflow with one verify job running the given step lines. */
const workflowWith = (steps: readonly string[]): string =>
  pipe(["jobs:", "  verify:", "    steps:", ...steps, ""], Arr.join("\n"));

/**
 * Workflow that names existing and missing paths in filters, defaults, actions, scripts, cache keys
 * and directories.
 * @hime5 msch.test.policy.workflow-paths
 */
const WORKFLOW_PATHS = `on:
  push:
    paths:
      - "apps/web/**"
      - "apps/gone/**"
      - "!docs/**"
    paths-ignore:
      - "*.md"
defaults:
  run:
    working-directory: apps/web
jobs:
  reuse:
    uses: ./.github/workflows/missing.yml
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: ./.github/actions/setup
      - uses: ./.github/actions/absent
      - uses: actions/setup-node@v6
        with:
          cache-dependency-path: |
            pnpm-lock.yaml
            apps/gone/pnpm-lock.yaml
      - run: node scripts/build.ts && bash scripts/absent.sh
      - run: node scripts/build.ts
        working-directory: \${{ matrix.dir }}
      - run: echo ok
        working-directory: apps/missing
      - uses: actions/cache@v5
        with:
          key: \${{ hashFiles('pnpm-lock.yaml', 'apps/gone/*.lock') }}
      - uses: actions/cache/restore@v5
        with:
          path: tools/.cache/pool.tar
      - run: tar -xf pool.tar
        working-directory: tools/.cache
`;

/**
 * Workflow that targets one workspace through path filters, filters, job names and scripts.
 * @hime5 msch.test.policy.scoped-workflow
 */
const SCOPED = `name: web
on:
  push:
    branches: [main]
    paths:
      - "apps/**"
  pull_request:
    paths-ignore:
      - "*.md"
jobs:
  mosaic-plan:
    runs-on: ubuntu-latest
    steps:
      - uses: dorny/paths-filter@v3
      - run: vp run --filter ./apps/web build
      - run: vp run -F "@scope/web" build
      - run: node apps/mosaic/scripts/plan.ts
`;

/**
 * Workflow that runs the same tasks in every workspace or one chosen at run time.
 * @hime5 msch.test.policy.generic-workflow
 */
const GENERIC = `name: verify
on:
  push:
    branches: [main]
jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - uses: ./.github/actions/setup
      - run: vp run -r verify
      - run: vp run --filter "./$DIRECTORY" release:linux
`;

/**
 * Repository files of a pnpm workspace with web and mosaic apps.
 * @hime5 msch.test.policy.workspace-files
 */
const WORKSPACE_FILES = {
  "pnpm-workspace.yaml": "packages:\n  - apps/*\n",
  "apps/mosaic/package.json": '{"name":"@scope/mosaic"}',
  "apps/mosaic/scripts/plan.ts": "",
  "apps/web/package.json": '{"name":"@scope/web"}',
  "package.json": "{}",
};

/**
 * Checks that run steps chaining, piping or listing several commands are reported, while folded
 * commands and composite actions are not.
 * @hime5 msch.test.policy.flags-multi-command-steps
 */
const flagsStepsWithMoreThanOneCommand = Effect.gen(function* flagsStepsWithMoreThanOneCommand() {
  const found = yield* findingsFor(
    {
      ".github/workflows/verify.yml": workflowWith([
        "      - run: |",
        "          vp install",
        "          vp run verify",
        "      - run: gh api repos | jq .name",
        "      - run: vp run build && vp run deploy",
        "      - run: vp run verify",
        "      - run: >-",
        "          gh workflow run autofix.yml",
        '          -f branch="$HEAD_BRANCH"',
        `      - run: vp run deploy -- --stage ${EXPRESSION_START} inputs.stage || 'prod' }}`,
        '      - run: echo "a && b; c | d"',
      ]),
      ".github/actions/setup/action.yml": pipe(
        ["runs:", "  using: composite", "  steps:", "    - run: |", "        a", "        b", ""],
        Arr.join("\n"),
      ),
    },
    ["workflow-script"],
  );

  expect(found).toStrictEqual([
    ".github/workflows/verify.yml:4 workflow-script",
    ".github/workflows/verify.yml:7 workflow-script",
    ".github/workflows/verify.yml:8 workflow-script",
  ]);
});

/**
 * Checks that workflow paths, actions, directories, scripts and hashFiles patterns naming nothing
 * are reported.
 * @hime5 msch.test.policy.reports-missing-paths
 */
const reportsMissingPaths = Effect.gen(function* reportsMissingPaths() {
  const found = yield* findingsFor(
    {
      ".github/actions/setup/action.yml": COMPOSITE,
      ".github/workflows/ci.yml": WORKFLOW_PATHS,
      ".gitignore": "out/\n",
      "README.md": "# readme\n",
      "apps/web/package.json": "{}",
      "apps/web/scripts/build.ts": "",
      "pnpm-lock.yaml": "",
    },
    ["workflow-path"],
  );

  expect(found).toStrictEqual([
    ".github/workflows/ci.yml:5 workflow-path",
    ".github/workflows/ci.yml:14 workflow-path",
    ".github/workflows/ci.yml:19 workflow-path",
    ".github/workflows/ci.yml:22 workflow-path",
    ".github/workflows/ci.yml:25 workflow-path",
    ".github/workflows/ci.yml:29 workflow-path",
    ".github/workflows/ci.yml:32 workflow-path",
  ]);
});

/**
 * Checks that a workflow whose paths all exist, including ignored generated ones, gets no finding.
 * @hime5 msch.test.policy.accepts-existing-paths
 */
const acceptsExistingPaths = Effect.gen(function* acceptsExistingPaths() {
  const found = yield* findingsFor(
    {
      ".github/actions/setup/action.yml": COMPOSITE,
      ".github/workflows/ci.yml": `on:
  pull_request:
    paths: ["apps/**"]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: ./.github/actions/setup
      - run: node apps/web/scripts/build.ts
      - run: cd apps/web && node scripts/build.ts
      - run: node out/generated.ts
`,
      ".gitignore": "out/\n",
      "apps/web/package.json": "{}",
      "apps/web/scripts/build.ts": "",
    },
    ["workflow-path"],
  );

  expect(found).toStrictEqual([]);
});

/**
 * Checks that path filters, jobs, actions and steps naming a single workspace are reported.
 * @hime5 msch.test.policy.reports-scoped-workflows
 */
const reportsScopedWorkflows = Effect.gen(function* reportsScopedWorkflows() {
  const found = yield* findingsFor(
    {
      ...WORKSPACE_FILES,
      ".github/actions/web/action.yml": COMPOSITE,
      ".github/workflows/mosaic.yml": SCOPED,
    },
    SCALE_RULES,
  );

  expect(found).toStrictEqual([
    ".github/actions/web/action.yml:1 workflow-package",
    ".github/workflows/mosaic.yml:1 workflow-package",
    ".github/workflows/mosaic.yml:1 workflow-package",
    ".github/workflows/mosaic.yml:5 workflow-path-filter",
    ".github/workflows/mosaic.yml:8 workflow-path-filter",
    ".github/workflows/mosaic.yml:11 workflow-package",
    ".github/workflows/mosaic.yml:14 workflow-path-filter",
    ".github/workflows/mosaic.yml:15 workflow-package",
    ".github/workflows/mosaic.yml:16 workflow-package",
    ".github/workflows/mosaic.yml:17 workflow-package",
  ]);
});

/**
 * Checks that a workflow running the same task across workspaces gets no finding.
 * @hime5 msch.test.policy.accepts-generic-workflows
 */
const acceptsGenericWorkflows = Effect.gen(function* acceptsGenericWorkflows() {
  const found = yield* findingsFor(
    {
      ...WORKSPACE_FILES,
      ".github/actions/setup/action.yml": COMPOSITE,
      ".github/workflows/verify.yml": GENERIC,
    },
    SCALE_RULES,
  );

  expect(found).toStrictEqual([]);
});

/**
 * Checks that a workflow pushing to git or using an auto-commit action is reported.
 * @hime5 msch.test.policy.reports-git-writes
 */
const reportsGitWrites = Effect.gen(function* reportsGitWrites() {
  const found = yield* findingsFor(
    {
      ".github/workflows/bump.yml": workflowWith([
        "      - run: git push origin main",
        "      - run: git status",
        "      - uses: stefanzweifel/git-auto-commit-action@v5",
        "      - run: echo ok",
      ]),
    },
    ["workflow-commit"],
  );

  expect(found).toStrictEqual([
    ".github/workflows/bump.yml:4 workflow-commit",
    ".github/workflows/bump.yml:6 workflow-commit",
  ]);
});

layer(fixtureLayer)("workflow policy", (it) => {
  it.effect(
    "flags workflow steps that run more than one command, but not composite actions",
    () => flagsStepsWithMoreThanOneCommand,
  );

  it.effect(
    "reports workflow paths, local actions, directories, scripts and hashFiles patterns that name nothing",
    () => reportsMissingPaths,
  );

  it.effect("accepts workflows whose paths all exist", () => acceptsExistingPaths);

  it.effect(
    "reports path filters and workflows, jobs, actions and steps that name one workspace",
    () => reportsScopedWorkflows,
  );

  it.effect(
    "accepts workflows that run the same task in every workspace",
    () => acceptsGenericWorkflows,
  );

  it.effect("reports a workflow that writes to git", () => reportsGitWrites);
});
