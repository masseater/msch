import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { fu4, lintText } from "@r_masseater/fu4";
import {
  FixtureFiles,
  fixtureLayer,
  gitRepositoryWith,
} from "@r_masseater/repo-kit/repository-fixtures";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Layer,
  Record as Rec,
  Schema,
  Stream,
  String as Str,
  pipe,
} from "effect";
import { ChildProcess } from "effect/process";
import { expect } from "vite-plus/test";

import { workflowPolicy } from "./policy.ts";

/** @hime5 msch.test.policy.rule-prefix */
const RULE_PREFIX = "msch/";

/** @hime5 msch.test.policy.timeout */
const TIMEOUT = 60_000;

const jsonText = Schema.encodeEffect(Schema.fromJsonString(Schema.String));

const findingsFor = Effect.fn(function* findingsFor(
  files: Readonly<Record<string, string>>,
  rules: readonly string[],
) {
  const root = yield* gitRepositoryWith(files);
  const found = yield* Effect.forEach(
    pipe(
      Rec.toEntries(files),
      Arr.filter(([path]) => Str.startsWith(".github/")(path)),
    ),
    ([path, text]) => lintText({ root, path, text, config: workflowPolicy() }),
    { concurrency: 1 },
  );
  return pipe(
    Arr.flatten(found),
    Arr.map(({ path, line, rule }) => ({
      rule: Str.replace(RULE_PREFIX, "")(rule),
      text: `${path}:${String(line)}`,
    })),
    Arr.filter(({ rule }) => Arr.contains(rules, rule)),
    Arr.map(({ rule, text }) => `${text} ${rule}`),
  );
});

/** @hime5 msch.test.policy.expression-start */
const EXPRESSION_START = "${{";

/** @hime5 msch.test.policy.scale-rules */
const SCALE_RULES = ["workflow-package", "workflow-path-filter"];

/** @hime5 msch.test.policy.composite-action */
const COMPOSITE = "runs:\n  using: composite\n  steps: []\n";

const workflowWith = (steps: readonly string[]): string =>
  pipe(["jobs:", "  verify:", "    steps:", ...steps, ""], Arr.join("\n"));

/** @hime5 msch.test.policy.workflow-paths */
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
      - uses: $/.github/actions/setup
      - uses: $/.github/actions/gone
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

/** @hime5 msch.test.policy.scoped-workflow */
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

/** @hime5 msch.test.policy.generic-workflow */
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

/** @hime5 msch.test.policy.workspace-files */
const WORKSPACE_FILES = {
  "pnpm-workspace.yaml": "packages:\n  - apps/*\n",
  "apps/mosaic/package.json": '{"name":"@scope/mosaic"}',
  "apps/mosaic/scripts/plan.ts": "",
  "apps/web/package.json": '{"name":"@scope/web"}',
  "package.json": "{}",
};

/** @hime5 msch.test.policy.flags-multi-command-steps */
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
        "      - run: |",
        "          vp run deploy \\",
        "            --stage prod",
        "      - run: |",
        "          # the next line is a command \\",
        "          vp install",
        "          vp run verify",
        "      - run: |",
        "          cat <<EOF",
        "          a && b",
        "          EOF",
        '      - run: sh -c "a && b"',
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
    ".github/workflows/verify.yml:18 workflow-script",
    ".github/workflows/verify.yml:26 workflow-script",
  ]);
});

/** @hime5 msch.test.policy.reports-missing-paths */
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
    ".github/workflows/ci.yml:21 workflow-path",
    ".github/workflows/ci.yml:24 workflow-path",
    ".github/workflows/ci.yml:27 workflow-path",
    ".github/workflows/ci.yml:31 workflow-path",
    ".github/workflows/ci.yml:34 workflow-path",
  ]);
});

/** @hime5 msch.test.policy.accepts-existing-paths */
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

/** @hime5 msch.test.policy.hash-files-workflow */
const HASH_FILES_WORKFLOW = `jobs:
  cache:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/cache@v5
        with:
          key: \${{ HASHFILES ('apps/gone/*.lock') }}
      - run: echo "hashFiles('not/an/expression')"
      - uses: actions/cache@v5
        with:
          key: \${{ hashFiles('unclosed }}
      - uses: actions/cache@v5
        with:
          key: \${{ 'hashFiles(''apps/gone/*.lock'')' }}
      - uses: actions/cache@v5
        with:
          key: \${{ hashFiles(contains(x, 'apps/gone/*.lock') && 'ok') }}
      - uses: actions/cache@v5
        with:
          key: \${{ format('{0}', hashFiles('apps/gone/*.lock')) }}
      - if: hashFiles('apps/gone/*.lock') != ''
        run: echo ok
      - uses: actions/cache@v5
        with:
          key: \${{ hashFiles(format('apps/gone/{0}', '*.lock')) }}
      - uses: actions/cache@v5
        with:
          key: \${{ hashFiles(format('{0}/{1}', format('{0}', ('apps/gone')), '*.lock')) }}
      - uses: actions/cache@v5
        with:
          key: \${{ hashFiles(format('{0}/{1}', '{1}', 'apps/gone')) }}
      - if: hashFiles('apps/gone/*.lock') != '' && \${{ vars.FLAG }} == '1'
        run: echo ok
      - uses: actions/cache@v5
        with:
          key: \${{ hashFiles('apps/\${{ env.APP }}/pnpm-lock.yaml') }}
      - if: "'\${{' == vars.X && hashFiles('apps/gone/*.lock') != ''"
        run: echo ok
`;

/** @hime5 msch.test.policy.composite-action-fixture */
const COMPOSITE_ACTION_FIXTURE = `runs:
  using: composite
  steps:
    - run: node scripts/missing-action.ts
`;

/** @hime5 msch.test.policy.scopes-hash-files-to-expressions */
const scopesHashFilesToExpressions = Effect.gen(function* scopesHashFilesToExpressions() {
  const found = yield* findingsFor(
    {
      ".github/workflows/cache.yml": HASH_FILES_WORKFLOW,
      ".github/actions/build/action.yml": COMPOSITE_ACTION_FIXTURE,
    },
    ["workflow-path"],
  );

  expect(found).toStrictEqual([
    ".github/workflows/cache.yml:7 workflow-path",
    ".github/workflows/cache.yml:20 workflow-path",
    ".github/workflows/cache.yml:21 workflow-path",
    ".github/workflows/cache.yml:25 workflow-path",
    ".github/workflows/cache.yml:28 workflow-path",
    ".github/workflows/cache.yml:32 workflow-path",
    ".github/workflows/cache.yml:37 workflow-path",
    ".github/actions/build/action.yml:4 workflow-path",
  ]);
});

/** @hime5 msch.test.policy.reports-scoped-workflows */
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

/** @hime5 msch.test.policy.accepts-generic-workflows */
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

/** @hime5 msch.test.policy.reports-git-writes */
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

/** @hime5 msch.test.policy.rules-of-other-files */
const RULES_OF_OTHER_FILES = ["msch/workflow-package", "msch/workflow-path"];

const reportedIn = Effect.fn(function* reportedIn(root: string) {
  const [command, ...args] = Str.split(fu4().task.command, " ");
  const handle = yield* ChildProcess.make(command, args, {
    cwd: root,
    extendEnv: true,
    stdin: "ignore",
    stderr: "ignore",
  });
  const shown = yield* handle.stdout.pipe(Stream.decodeText(), Stream.mkString);
  return pipe(
    RULES_OF_OTHER_FILES,
    Arr.filter((rule) => Str.includes(rule)(shown)),
  );
}, Effect.scoped);

/** @hime5 msch.test.policy.reports-changes-elsewhere */
const reportsChangesElsewhere = Effect.gen(function* reportsChangesElsewhere() {
  const fileSystem = yield* FileSystem.FileSystem;
  const fixtures = yield* FixtureFiles;
  const policy = yield* jsonText(`${import.meta.dirname}/policy.ts`);
  const root = yield* gitRepositoryWith({
    ...WORKSPACE_FILES,
    "package.json": '{"type":"module"}',
    "vite.config.ts": `import { workflowPolicy } from ${policy};\n\nexport default { fu4: workflowPolicy() };\n`,
    ".github/workflows/verify.yml": workflowWith([
      "      - run: node scripts/build.ts",
      "      - run: vp run --filter @scope/gallery build",
    ]),
    "scripts/build.ts": "",
  });
  const before = yield* reportedIn(root);
  yield* fileSystem.remove(`${root}/scripts/build.ts`);
  yield* fixtures.writeFile(`${root}/apps/gallery/package.json`, '{"name":"@scope/gallery"}');
  const after = yield* reportedIn(root);

  expect({ before, after }).toStrictEqual({ before: [], after: RULES_OF_OTHER_FILES });
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("workflow policy", (it) => {
  it.effect(
    "reports a removed script and an added workspace after the unchanged workflow passed",
    () => reportsChangesElsewhere,
    TIMEOUT,
  );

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
    "scopes hashFiles checks to expression spans and drops unclosed quotes",
    () => scopesHashFilesToExpressions,
  );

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
