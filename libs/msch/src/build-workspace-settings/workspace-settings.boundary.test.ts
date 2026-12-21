import { layer } from "@effect/vitest";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Option } from "effect";
import { expect } from "vite-plus/test";

import { workspaceSettings } from "./run-workspace-settings.ts";

/** @hime5 msch.workspace-settings.test.workspace */
const WORKSPACE = "packages:\n  - apps/*\n  - libs/*\n";

/** @hime5 msch.workspace-settings.test.manifest */
const MANIFEST = `{ "name": "web", "imports": { "#/*": "./src/*" } }`;

/** @hime5 msch.workspace-settings.test.vite-caches */
const VITE_CACHES = [
  { pattern: "!**/node_modules/.vite*", base: "workspace" },
  { pattern: "!**/node_modules/.vite*/**", base: "workspace" },
];

/** @hime5 msch.workspace-settings.test.shadcn */
const SHADCN = `{ "aliases": { "ui": "#/shared/ui" } }`;

const settingsOf = Effect.fn(function* settingsOf(files: Readonly<Record<string, string>>) {
  const root = yield* gitRepositoryWith({ "pnpm-workspace.yaml": WORKSPACE, ...files });
  return yield* Effect.promise(() => workspaceSettings({ root }));
});

/** @hime5 msch.workspace-settings.test.web-config */
const WEB_CONFIG = `import { defineConfig } from "vite-plus";

export default defineConfig(({ mode }) => ({
  msch: {
    lint: {
      overrides: [
        { files: ["worker/**/*.ts"], excludeFiles: ["**/*.test.ts"], rules: { "eslint/no-console": ["error", { allow: ["warn"] }] } },
        { files: ["src/serve.ts"], rules: { "import/no-nodejs-modules": ["error", { allow: [\`node:http\`] }] } },
      ],
    },
    devDependencies: { "spans are sent from the SDK in tests": { use: ["instrumentation"], dependencies: ["miniflare"] } },
    dependencies: { "the screen is traced by the browser SDK": { use: ["instrumentation"] } },
  },
  mode,
}));
`;

/** @hime5 msch.workspace-settings.test.literal-settings */
const LITERAL_SETTINGS = {
  members: ["apps/web", "libs/own"],
  plugins: [],
  ignoredDirectories: VITE_CACHES,
  lint: {
    overrides: [
      {
        files: ["apps/web/worker/**/*.ts"],
        excludeFiles: ["apps/web/**/*.test.ts"],
        rules: { "eslint/no-console": ["error", { allow: ["warn"] }] },
      },
      {
        files: ["apps/web/src/serve.ts"],
        rules: { "import/no-nodejs-modules": ["error", { allow: ["node:http"] }] },
      },
    ],
    oracles: [],
    shadcnUi: ["apps/web/src/shared/ui/**"],
    publicEntries: [],
    deployEntries: [],
    siteEntries: [],
    launchedEntries: [],
    alchemyRuntimeClasses: [],
  },
  testProjects: [
    {
      extends: "apps/web/vite.config.ts",
      root: "apps/web",
      test: { name: "web", isolate: false },
    },
  ],
  tasks: { verify: [], test: ["own#test"], native: [] },
  devDependencies: {
    "apps/web: spans are sent from the SDK in tests": {
      workspaces: ["apps/web"],
      dependencies: ["@opentelemetry/*", "dd-trace", "newrelic", "miniflare"],
    },
  },
  dependencies: {
    "apps/web: the screen is traced by the browser SDK": {
      workspaces: ["apps/web"],
      dependencies: ["@opentelemetry/*", "dd-trace", "newrelic"],
    },
  },
  indexSkill: Option.none(),
  fallow: [],
};

/** @hime5 msch.workspace-settings.test.reads-literal */
const readsLiteralSettings = Effect.gen(function* readsLiteralSettings() {
  const settings = yield* settingsOf({
    "apps/web/vite.config.ts": WEB_CONFIG,
    "apps/web/components.json": SHADCN,
    "apps/web/package.json": MANIFEST,
    "libs/own/package.json": `{ "name": "own" }`,
    "libs/own/vite.config.ts": `export default { run: { tasks: { test: "vp test run" } } };\n`,
    "libs/fixture/nested/vite.config.ts": `export default { msch: { lint: { overrides: [] } } };\n`,
  });

  expect(settings).toStrictEqual(LITERAL_SETTINGS);
});

/** @hime5 msch.workspace-settings.test.reads-tasks */
const readsTasks = Effect.gen(function* readsTasks() {
  const settings = yield* settingsOf({
    "libs/own/package.json": `{ "name": "own" }`,
    "libs/own/vite.config.ts": `export default { run: { tasks: { verify: { command: [], dependsOn: ["lint"] } } } };\n`,
    "libs/other/package.json": `{ "name": "other" }`,
    "libs/other/vite.config.ts": `export default { run: { tasks: { build: { command: "vp pack" } } } };\n`,
    "libs/rust/package.json": `{ "name": "rust" }`,
    "libs/rust/vite.config.ts": `export default { run: { tasks: { "cargo-test": "cargo test -p rust" } } };\n`,
  });

  expect(settings.tasks).toStrictEqual({
    verify: ["own#verify"],
    test: ["rust#cargo-test"],
    native: [],
  });
});

/** @hime5 msch.workspace-settings.test.reads-fallow */
const readsFallowSettings = Effect.gen(function* readsFallowSettings() {
  const settings = yield* settingsOf({
    "libs/own/package.json": `{ "name": "own" }`,
    "libs/own/vite.config.ts": `export default { msch: { fallow: { dynamicallyLoaded: ["src/worker.ts"], ignoreDependencies: ["langium-cli"], ignoreExports: [{ file: "src/catalog/*/work.ts", exports: ["work"] }], allowImports: ["libs", "apps/slides"] } } };\n`,
  });

  expect(settings.fallow).toStrictEqual([
    {
      dynamicallyLoaded: ["libs/own/src/worker.ts"],
      ignoreExports: [{ file: "libs/own/src/catalog/*/work.ts", exports: ["work"] }],
      workspaces: { settings: { "libs/own": { ignoreDependencies: ["langium-cli"] } } },
      boundaries: { rules: [{ from: "libs/own", allow: ["libs", "apps/slides"] }] },
    },
  ]);
});

/** @hime5 msch.workspace-settings.test.addon-manifest */
const ADDON_MANIFEST = `{ "name": "addon", "native": { "binary": "addon", "targets": ["linux-x64-gnu"] } }`;

/** @hime5 msch.workspace-settings.test.addon-config */
const ADDON_CONFIG = `import { addonTasks } from "./tasks.ts";\nexport default { run: { tasks: { ...addonTasks() } } };\n`;

/** @hime5 msch.workspace-settings.test.reads-native */
const readsNativeOfAddons = Effect.gen(function* readsNativeOfAddons() {
  const settings = yield* settingsOf({
    "libs/addon/package.json": ADDON_MANIFEST,
    "libs/addon/vite.config.ts": ADDON_CONFIG,
    "libs/presets/package.json": `{ "name": "presets" }`,
    "libs/presets/vite.config.ts": `export default { run: { tasks: { native: "node bin/extract.ts" } } };\n`,
    "libs/plain/package.json": `{ "name": "plain" }`,
    "libs/plain/vite.config.ts": ADDON_CONFIG,
  });

  expect(settings.tasks.native).toStrictEqual(["addon#native", "presets#native"]);
});

/** @hime5 msch.workspace-settings.test.shares-workers */
const sharesTestWorkers = Effect.gen(function* sharesTestWorkers() {
  const settings = yield* settingsOf({
    "apps/shared/package.json": `{ "name": "shared" }`,
    "apps/shared/vite.config.ts": `export default { test: { include: ["src/**/*.test.ts"] } };\n`,
    "apps/isolated/package.json": `{ "name": "isolated" }`,
    "apps/isolated/vite.config.ts": `export default { test: { isolate: true } };\n`,
    "libs/bare/package.json": `{ "name": "bare" }`,
    "libs/addon/package.json": `{ "name": "addon" }`,
    "libs/addon/vite.config.ts": `import { addonTasks } from "./tasks.ts";\nexport default { run: { tasks: { verify: { command: [], dependsOn: ["test", "build"] }, ...addonTasks() } } };\n`,
  });

  expect(settings.testProjects).toStrictEqual([
    {
      extends: "apps/isolated/vite.config.ts",
      root: "apps/isolated",
      test: { name: "isolated", isolate: true },
    },
    {
      extends: "apps/shared/vite.config.ts",
      root: "apps/shared",
      test: { name: "shared", isolate: false },
    },
    { extends: false, root: "libs/bare", test: { name: "bare", isolate: false } },
  ]);
});

/** @hime5 msch.workspace-settings.test.lists-public-entries */
const listsPublicEntries = Effect.gen(function* listsPublicEntries() {
  const settings = yield* settingsOf({
    "libs/rule/package.json": `{ "name": "rule", "exports": { ".": "./src/index.ts", "./package.json": "./package.json" } }`,
    "libs/built/package.json": `{ "name": "built", "exports": { ".": { "types": "./dist/index.d.mts", "default": "./dist/index.mjs" }, "./strict": "./dist/strict.mjs" }, "bin": { "built": "./dist/cli.mjs" } }`,
    "libs/built/vite.config.ts": `export default { pack: { entry: ["src/index.ts", "src/strict.ts", "src/cli.ts"] } };\n`,
  });

  expect(settings.lint.publicEntries).toStrictEqual([
    "libs/built/src/index.ts",
    "libs/built/src/strict.ts",
    "libs/built/src/cli.ts",
    "libs/rule/src/index.ts",
  ]);
});

/** @hime5 msch.workspace-settings.test.lists-members */
const listsMembersAndIgnoredDirectories = Effect.gen(function* listsMembersAndIgnoredDirectories() {
  const settings = yield* settingsOf({
    ".gitignore": "dist/\n",
    "apps/web/package.json": `{ "name": "web" }`,
    "apps/web/src/app/main.ts": "export const main = 1;\n",
    "libs/flat/package.json": `{ "name": "flat" }`,
    "libs/crate/package.json": `{ "name": "crate" }`,
    "libs/crate/Cargo.toml": '[package]\nname = "crate"\n',
    "libs/crate/src/lib.rs": "mod shared;\n",
  });

  expect(settings.members).toStrictEqual(["apps/web", "libs/crate", "libs/flat"]);
  expect(settings.ignoredDirectories).toStrictEqual([
    { pattern: "!**/dist", base: "workspace" },
    { pattern: "!**/dist/**", base: "workspace" },
    ...VITE_CACHES,
  ]);
});

/** @hime5 msch.workspace-settings.test.leaves-out-plugins */
const leavesOutClaudeCodePlugins = Effect.gen(function* leavesOutClaudeCodePlugins() {
  const settings = yield* settingsOf({
    "apps/web/package.json": `{ "name": "web" }`,
    "libs/plugin/package.json": `{ "name": "plugin" }`,
    "libs/plugin/.claude-plugin/plugin.json": `{ "name": "plugin" }`,
    "libs/plugin/hooks/stop.ts": "export const stop = 1;\n",
  });

  expect(settings.members).toStrictEqual(["apps/web"]);
});

/** @hime5 msch.workspace-settings.test.lists-oracle-workspaces */
const listsOracleWorkspaces = Effect.gen(function* listsOracleWorkspaces() {
  const settings = yield* settingsOf({
    "libs/kit/package.json": `{ "name": "kit" }`,
    "libs/kit/vite.config.ts": `export default { msch: { oracles: true } };\n`,
    "libs/plain/package.json": `{ "name": "plain" }`,
    "libs/plain/vite.config.ts": `export default {};\n`,
  });

  expect(settings.lint.oracles).toStrictEqual(["libs/kit"]);
});

/** @hime5 msch.workspace-settings.test.leaves-mods-to-claude-code-types */
const leavesModsToClaudeCodeTypes = Effect.gen(function* leavesModsToClaudeCodeTypes() {
  const settings = yield* settingsOf({
    "libs/mod/package.json": `{ "name": "mod" }`,
    "libs/mod/vite.config.ts": `export default {};\n`,
    "libs/mod/hooks/hooks.json": `{ "modules": ["./register.ts"] }`,
    "libs/plain/package.json": `{ "name": "plain" }`,
  });

  expect(settings.lint.overrides).toStrictEqual([
    { files: ["libs/mod/hooks/**/*.{ts,tsx}"], rules: { "msch-lint/get-or-insert": "off" } },
  ]);
});

layer(fixtureLayer)("workspace settings", (it) => {
  it.effect(
    "lists the member workspaces and the directories .gitignore hides",
    () => listsMembersAndIgnoredDirectories,
  );

  it.effect(
    "leaves Claude Code plugins out of the members, because Claude Code fixes their layout",
    () => leavesOutClaudeCodePlugins,
  );

  it.effect(
    "reads msch settings and tasks of each workspace without running it, roots its patterns and leaves out workspaces that test themselves",
    () => readsLiteralSettings,
  );

  it.effect(
    "names the verify task of each workspace and the build of each workspace that exports dist",
    () => readsTasks,
  );

  it.effect(
    "names the native task of each workspace whose config writes one or whose manifest ships a native addon",
    () => readsNativeOfAddons,
  );

  it.effect(
    "shares test workers between the files of a workspace unless its config sets test.isolate to true, and leaves out a workspace whose verify runs its own test task",
    () => sharesTestWorkers,
  );

  it.effect(
    "reads the fallow settings of a workspace from msch.fallow and roots its paths",
    () => readsFallowSettings,
  );

  it.effect(
    "lists the source files a package exposes, following dist targets back to pack entries",
    () => listsPublicEntries,
  );

  it.effect("collects workspaces that opt into msch.oracles", () => listsOracleWorkspaces);

  it.effect(
    "turns get-or-insert off in mods, because the claude-code types they check against lack getOrInsertComputed",
    () => leavesModsToClaudeCodeTypes,
  );
});
