import { layer } from "@effect/vitest";
import { fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Option } from "effect";
import { expect } from "vite-plus/test";

import { MANIFEST, SHADCN, VITE_CACHES, settingsOf } from "./workspace-settings.test.support.ts";

/**
 * Web app config with lint overrides and options that depend on the mode.
 * @hime5 msch.workspace-settings.test.web-config
 */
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

/**
 * Settings expected from the literal parts of the fixture configs.
 * @hime5 msch.workspace-settings.test.literal-settings
 */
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
    shadcnUi: ["apps/web/src/shared/ui/**"],
    publicEntries: [],
    deployEntries: [],
    siteEntries: [],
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
  kinds: { "apps/web": "vertical-slice-architecture", "libs/own": "module-tree" },
};

/**
 * Case where the literal settings of the workspaces are read and nested fixtures are left out.
 * @hime5 msch.workspace-settings.test.reads-literal
 */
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

/**
 * Case where the run tasks of each workspace are read.
 * @hime5 msch.workspace-settings.test.reads-tasks
 */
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

/**
 * Case where fallow settings are read with paths made relative to the repository.
 * @hime5 msch.workspace-settings.test.reads-fallow
 */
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

/**
 * Manifest of a native addon workspace with its binary and targets.
 * @hime5 msch.workspace-settings.test.addon-manifest
 */
const ADDON_MANIFEST = `{ "name": "addon", "native": { "binary": "addon", "targets": ["linux-x64-gnu"] } }`;

/**
 * Config that spreads the addon tasks into a workspace.
 * @hime5 msch.workspace-settings.test.addon-config
 */
const ADDON_CONFIG = `import { addonTasks } from "./tasks.ts";\nexport default { run: { tasks: { ...addonTasks() } } };\n`;

/**
 * Case where only workspaces with a native section count as addons.
 * @hime5 msch.workspace-settings.test.reads-native
 */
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

/**
 * Case where workspaces are sorted into those that share test workers and those that isolate them.
 * @hime5 msch.workspace-settings.test.shares-workers
 */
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
    "apps/isolated",
    {
      extends: "apps/shared/vite.config.ts",
      root: "apps/shared",
      test: { name: "shared", isolate: false },
    },
    { extends: false, root: "libs/bare", test: { name: "bare", isolate: false } },
  ]);
});

/**
 * Case where the public entries come from source exports and from the pack entries of built
 * packages.
 * @hime5 msch.workspace-settings.test.lists-public-entries
 */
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

/**
 * Case where members and the directories to ignore, such as git-ignored and Rust ones, are listed.
 * @hime5 msch.workspace-settings.test.lists-members
 */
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

/**
 * Case where a Claude Code plugin is not counted as a workspace member.
 * @hime5 msch.workspace-settings.test.leaves-out-plugins
 */
const leavesOutClaudeCodePlugins = Effect.gen(function* leavesOutClaudeCodePlugins() {
  const settings = yield* settingsOf({
    "apps/web/package.json": `{ "name": "web" }`,
    "libs/plugin/package.json": `{ "name": "plugin" }`,
    "libs/plugin/.claude-plugin/plugin.json": `{ "name": "plugin" }`,
    "libs/plugin/hooks/stop.ts": "export const stop = 1;\n",
  });

  expect(settings.members).toStrictEqual(["apps/web"]);
});

/**
 * Case where each workspace's architecture kind is declared or derived.
 * @hime5 msch.workspace-settings.test.derives-kinds
 */
const derivesKinds = Effect.gen(function* derivesKinds() {
  const settings = yield* settingsOf({
    "apps/web/package.json": MANIFEST,
    "libs/big/package.json": `{ "name": "big" }`,
    "libs/big/vite.config.ts": `export default { msch: { kind: "vertical-slice-architecture" } };\n`,
    "libs/small/package.json": `{ "name": "small" }`,
  });

  expect(settings.kinds).toStrictEqual({
    "apps/web": "vertical-slice-architecture",
    "libs/big": "vertical-slice-architecture",
    "libs/small": "module-tree",
  });
});

layer(fixtureLayer)("workspace settings", (it) => {
  it.effect(
    "lays out apps as vertical slices and every other workspace as a module tree unless it raises itself",
    () => derivesKinds,
  );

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
});
