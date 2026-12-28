import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkVitePlus } from "./vite-plus-checks.ts";

/** @hime5 msch.test.vite-plus-checks.block-start */
const BLOCK_START = Arr.join(["<!--", "VITE PLUS START", "-->"], "");

/** @hime5 msch.test.vite-plus-checks.workspace-file */
const WORKSPACE_FILE = "packages:\n  - apps/*\n";

/** @hime5 msch.test.vite-plus-checks.prepared-package */
const PREPARED_PACKAGE = '{ "scripts": { "prepare": "vp config && msch --prepare" } }\n';

const findingsFor = Effect.fn(function* findingsFor(files: Readonly<Record<string, string>>) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({ "package.json": PREPARED_PACKAGE, ...files });
  const problems = yield* checkVitePlus(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
    ),
  );
});

/** @hime5 msch.test.vite-plus-checks.flags-non-lifecycle-scripts */
const flagsScriptsThatAreNotLifecycleScripts = Effect.gen(
  function* flagsScriptsThatAreNotLifecycleScripts() {
    const findings = yield* findingsFor({
      "package.json":
        '{\n  "scripts": {\n    "prepare": "vp config && msch --prepare",\n    "test": "vp test run",\n    "lint:design": "design.md lint DESIGN.md"\n  }\n}\n',
      "apps/site/package.json":
        '{\n  "scripts": {\n    "postinstall": "node setup.ts",\n    "prepublishOnly": "vp run build"\n  }\n}\n',
    });

    expect(findings).toStrictEqual([
      "package.json:4 package-script",
      "package.json:5 package-script",
    ]);
  },
);

/** @hime5 msch.test.vite-plus-checks.flags-cargo-test */
const flagsCargoTestCommands = Effect.gen(function* flagsCargoTestCommands() {
  const findings = yield* findingsFor({
    "vite.config.ts":
      'export default {\n  run: {\n    tasks: {\n      one: "cargo test --locked",\n      two: "cargo nextest run --no-tests=pass",\n      three: "cargo clippy",\n    },\n  },\n};\n',
    "AGENTS.md": "Run `cargo test`.\n",
  });

  expect(findings).toStrictEqual(["vite.config.ts:4 cargo-test-command"]);
});

/** @hime5 msch.test.vite-plus-checks.flags-package-managers-everywhere */
const flagsPackageManagersInEveryCommandSurface = Effect.gen(
  function* flagsPackageManagersInEveryCommandSurface() {
    const findings = yield* findingsFor({
      "pnpm-workspace.yaml": WORKSPACE_FILE,
      "package.json":
        '{\n  "scripts": {\n    "prepare": "msch --prepare && pnpm exec skills install"\n  }\n}\n',
      "vite.config.ts":
        'export default {\n  run: {\n    tasks: {\n      size: "npx size-limit",\n      verify: { command: ["vp check", "pnpm audit"], dependsOn: ["size"] },\n    },\n  },\n};\n',
      "apps/site/package.json": '{ "name": "site" }\n',
      "apps/site/vite.config.ts":
        'export default {\n  run: { tasks: { deploy: { command: "bunx alchemy deploy", cache: false } } },\n};\n',
      ".github/workflows/verify.yml":
        "jobs:\n  verify:\n    steps:\n      - run: pnpm install --frozen-lockfile\n      - run: vp run verify\n",
      ".github/actions/setup/action.yml":
        "runs:\n  using: composite\n  steps:\n    - run: CI=1 npm ci\n      shell: bash\n",
      ".vite-hooks/pre-push": "vp run verify\nyarn test\n",
      ".mcp.json":
        '{\n  "mcpServers": {\n    "docs": { "command": "npx", "args": ["-y", "docs-mcp"] },\n    "fallow": { "command": "vp", "args": ["exec", "fallow-mcp"] },\n    "quoted": { "command": "echo", "args": ["a;pnpm"] }\n  }\n}\n',
    });

    expect(findings).toStrictEqual([
      ".github/actions/setup/action.yml:4 package-manager-command",
      ".github/workflows/verify.yml:4 package-manager-command",
      ".mcp.json:3 package-manager-command",
      ".vite-hooks/pre-push:2 package-manager-command",
      "apps/site/vite.config.ts:2 package-manager-command",
      "package.json:3 package-manager-command",
      "vite.config.ts:4 package-manager-command",
      "vite.config.ts:5 package-manager-command",
    ]);
  },
);

/** @hime5 msch.test.vite-plus-checks.passes-package-manager-names */
const passesCommandsThatOnlyNameAPackageManager = Effect.gen(
  function* passesCommandsThatOnlyNameAPackageManager() {
    const findings = yield* findingsFor({
      "vite.config.ts":
        'export default {\n  run: { tasks: { pack: "vp pm pack", audit: "vp exec pnpm-audit-export" } },\n};\n',
      ".github/workflows/verify.yml":
        'jobs:\n  verify:\n    steps:\n      - run: echo "pnpm install is not needed"\n      - run: vp install\n',
      "apps/server/Dockerfile": "FROM node:26\nRUN npm install --omit=dev\n",
      "docs/setup.md": "pnpm install で依存を入れる。\n",
    });

    expect(findings).toStrictEqual([]);
  },
);

/** @hime5 msch.test.vite-plus-checks.flags-package-managers-in-agent-docs */
const flagsPackageManagersInAgentDocCode = Effect.gen(
  function* flagsPackageManagersInAgentDocCode() {
    const findings = yield* findingsFor({
      "AGENTS.md":
        "# AGENTS.md\n\n`npm` には出さない。`pnpm-workspace.yaml` を読む。\n\n```sh\nvp install\npnpm exec tsc\n```\n",
      "apps/site/AGENTS.md":
        "# site\n\nスキルは `pnpm exec intent load site#deploy` で読む。\n\n`vp exec intent list` を先に流す。\n",
      "apps/site/CLAUDE.md": "@AGENTS.md\n",
      "README.md": "# site\n\n`npx site-cli login` で始める。\n",
    });

    expect(findings).toStrictEqual([
      "AGENTS.md:6 package-manager-command",
      "apps/site/AGENTS.md:3 package-manager-command",
    ]);
  },
);

/** @hime5 msch.test.vite-plus-checks.flags-inline-node-code */
const flagsInlineNodeCode = Effect.gen(function* flagsInlineNodeCode() {
  const findings = yield* findingsFor({
    "libs/a/package.json":
      '{\n  "scripts": {\n    "prepublishOnly": "node -e \\"process.exit(1)\\" && vp run build"\n  }\n}\n',
    "vite.config.ts":
      'export default {\n  run: {\n    tasks: {\n      read: "node --print 1",\n      short: "node -pe 1",\n      file: "node bin/read.ts",\n      typed: "node --experimental-strip-types bin/read.ts",\n      serve: "node bin/serve.ts -p 3000 --eval none",\n      loaded: "node --import ./register.ts -p 1",\n    },\n  },\n};\n',
    ".github/workflows/verify.yml":
      "jobs:\n  verify:\n    steps:\n      - run: node -e 'console.log(1)'\n      - run: node bin/check.ts\n",
    "docs/setup.md": "`node -e 'x'` を書かない。\n",
  });

  expect(findings).toStrictEqual([
    ".github/workflows/verify.yml:4 inline-script",
    "libs/a/package.json:3 inline-script",
    "vite.config.ts:4 inline-script",
    "vite.config.ts:5 inline-script",
    "vite.config.ts:9 inline-script",
  ]);
});

/** @hime5 msch.test.vite-plus-checks.flags-skipped-gates */
const flagsSkippedGatesAndFilterTasks = Effect.gen(function* flagsSkippedGatesAndFilterTasks() {
  const findings = yield* findingsFor({
    "vite.config.ts":
      'export default {\n  run: {\n    tasks: {\n      push: "git push --no-verify",\n      land: "gh pr merge 12 --squash --admin",\n      web: "vp run --filter web build",\n      all: "vp run -r build",\n      merge: "gh pr merge 12 --squash",\n      bench: "vp run bench-all --filter render",\n      limited: "vp run --concurrency-limit 1 -F web build",\n    },\n  },\n};\n',
    ".github/workflows/merge.yml":
      "jobs:\n  merge:\n    steps:\n      - run: git commit --no-verify -m release\n      - run: vp run --filter web deploy\n",
  });

  expect(findings).toStrictEqual([
    ".github/workflows/merge.yml:4 skipped-gate",
    "vite.config.ts:4 skipped-gate",
    "vite.config.ts:5 skipped-gate",
    "vite.config.ts:6 filter-task",
    "vite.config.ts:10 filter-task",
  ]);
});

/** @hime5 msch.test.vite-plus-checks.flags-vite-plus-block */
const flagsTheVitePlusBlockInAgentDocs = Effect.gen(function* flagsTheVitePlusBlockInAgentDocs() {
  const findings = yield* findingsFor({
    "AGENTS.md": `# AGENTS.md\n\n${BLOCK_START}\n\n# Using Vite+\n`,
    "apps/site/AGENTS.md": "# site\n",
    "docs/vite-plus.md": `${BLOCK_START}\n`,
  });

  expect(findings).toStrictEqual(["AGENTS.md:3 vite-plus-block"]);
});

/** @hime5 msch.test.vite-plus-checks.flags-missing-prepare */
const flagsRootsThatMschDoesNotPrepare = Effect.gen(function* flagsRootsThatMschDoesNotPrepare() {
  const withoutScript = yield* findingsFor({ "package.json": '{ "name": "tools" }\n' });
  const inWorkspace = yield* findingsFor({
    "pnpm-workspace.yaml": WORKSPACE_FILE,
    "package.json": '{ "scripts": { "prepare": "vp config" } }\n',
    "apps/site/package.json": PREPARED_PACKAGE,
  });

  expect([withoutScript, inWorkspace]).toStrictEqual([
    ["package.json:1 missing-prepare"],
    ["package.json:1 missing-prepare"],
  ]);
});

/** @hime5 msch.test.vite-plus-checks.flags-effect-patches */
const flagsPatchesThatPrepareMakes = Effect.gen(function* flagsPatchesThatPrepareMakes() {
  const findings = yield* findingsFor({
    "package.json":
      '{\n  "scripts": {\n    "prepare": "effect-tsgo patch --oxlint --tsrs && msch --prepare"\n  }\n}\n',
    "vite.config.ts":
      'export default { run: { tasks: { diagnose: "effect-tsgo diagnostics --project tsconfig.json" } } };\n',
  });

  expect(findings).toStrictEqual(["package.json:3 effect-patch-command"]);
});

/** @hime5 msch.test.vite-plus-checks.flags-workflow-aliases-and-merges */
const flagsWorkflowAliasesAndMerges = Effect.gen(function* flagsWorkflowAliasesAndMerges() {
  const findings = yield* findingsFor({
    ".github/workflows/alias.yml": Arr.join(
      [
        "x-step: &step",
        "  run: npm run build",
        "x-steps: &steps",
        "  - run: pnpm test",
        "x-job: &job",
        "  steps:",
        "    - run: yarn lint",
        "jobs:",
        "  merge-step:",
        "    steps:",
        "      - <<: *step",
        "  alias-steps:",
        "    steps: *steps",
        "  alias-job: *job",
        "",
      ],
      "\n",
    ),
  });

  expect(findings).toStrictEqual([
    ".github/workflows/alias.yml:2 package-manager-command",
    ".github/workflows/alias.yml:4 package-manager-command",
    ".github/workflows/alias.yml:7 package-manager-command",
  ]);
});

layer(fixtureLayer)("commands run through Vite+", (it) => {
  it.effect(
    "flags a root package.json whose prepare script does not run msch --prepare",
    () => flagsRootsThatMschDoesNotPrepare,
  );

  it.effect(
    "flags a patch that msch --prepare already makes, but not other commands of the same tool",
    () => flagsPatchesThatPrepareMakes,
  );

  it.effect(
    "flags package.json scripts that are not lifecycle scripts",
    () => flagsScriptsThatAreNotLifecycleScripts,
  );

  it.effect(
    "flags cargo test in commands, but not cargo nextest or prose",
    () => flagsCargoTestCommands,
  );

  it.effect(
    "flags node code written inside a command, but not the arguments of a script",
    () => flagsInlineNodeCode,
  );

  it.effect(
    "flags package managers in scripts, tasks, steps, hooks and MCP commands",
    () => flagsPackageManagersInEveryCommandSurface,
  );

  it.effect(
    "passes quoted text, Dockerfiles and prose that only name a package manager",
    () => passesCommandsThatOnlyNameAPackageManager,
  );

  it.effect(
    "flags package managers in code in agent docs, but not names or READMEs",
    () => flagsPackageManagersInAgentDocCode,
  );

  it.effect(
    "flags flags that skip a gate and tasks that wrap --filter, but not the arguments of a task",
    () => flagsSkippedGatesAndFilterTasks,
  );

  it.effect("flags the Vite+ block in agent docs", () => flagsTheVitePlusBlockInAgentDocs);
});

layer(fixtureLayer)("workflow aliases and merge keys", (it) => {
  it.effect(
    "flags aliased and merged workflow jobs, steps, and run commands",
    () => flagsWorkflowAliasesAndMerges,
  );
});
