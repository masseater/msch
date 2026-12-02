import { layer } from "@effect/vitest";
import { Effect, Option } from "effect";
import { expect } from "vite-plus/test";

import { gitRepositoryWith, fixtureLayer } from "#/shared/lib/repository.test.support.ts";

import { workspaceSettings } from "./workspace-settings.ts";

const RULE_SETS = { traced: { "eslint/no-console": ["error", { allow: ["warn"] }] } };
const DEPENDENCY_SETS = { telemetry: ["@opentelemetry/sdk-trace-base"] };

const WORKSPACE = "packages:\n  - apps/*\n  - libs/*\n";
const MANIFEST = `{ "name": "web", "imports": { "#/*": "./src/*" } }`;
const VITE_CACHES = [
  { pattern: "!**/node_modules/.vite*", base: "workspace" },
  { pattern: "!**/node_modules/.vite*/**", base: "workspace" },
];
const SHADCN = `{ "aliases": { "ui": "#/shared/ui" } }`;

const settingsOf = Effect.fn("settingsOf")(function* settingsOf(
  files: Readonly<Record<string, string>>,
) {
  const root = yield* gitRepositoryWith({ "pnpm-workspace.yaml": WORKSPACE, ...files });
  return yield* Effect.promise(() =>
    workspaceSettings({ root, ruleSets: RULE_SETS, dependencySets: DEPENDENCY_SETS }),
  );
});

const WEB_CONFIG = `import { defineConfig } from "vite-plus";

export default defineConfig(({ mode }) => ({
  msch: {
    lint: {
      overrides: [
        { files: ["worker/**/*.ts"], excludeFiles: ["**/*.test.ts"], use: ["traced"] },
        { files: ["src/serve.ts"], rules: { "import/no-nodejs-modules": ["error", { allow: [\`node:http\`] }] } },
      ],
    },
    devDependencies: { "spans are sent from the SDK in tests": { use: ["telemetry"], dependencies: ["miniflare"] } },
    dependencies: { "the screen is traced by the browser SDK": { use: ["telemetry"] } },
  },
  mode,
}));
`;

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
      dependencies: ["@opentelemetry/sdk-trace-base", "miniflare"],
    },
  },
  dependencies: {
    "apps/web: the screen is traced by the browser SDK": {
      workspaces: ["apps/web"],
      dependencies: ["@opentelemetry/sdk-trace-base"],
    },
  },
  indexSkill: Option.none(),
  articles: [],
};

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

const readsArticleStores = Effect.gen(function* readsArticleStores() {
  const settings = yield* settingsOf({
    "apps/zenn/package.json": `{ "name": "zenn" }`,
    "apps/zenn/vite.config.ts": `export default { msch: { text: { use: ["zenn"] } } };\n`,
    "apps/web/package.json": `{ "name": "web" }`,
    "apps/web/vite.config.ts": `export default {};\n`,
  });
  expect(settings.articles).toStrictEqual([
    "apps/zenn/articles/**/*.md",
    "apps/zenn/books/**/*.md",
  ]);
});

const ADDON_MANIFEST = `{ "name": "addon", "native": { "binary": "addon", "targets": ["linux-x64-gnu"] } }`;
const ADDON_CONFIG = `import { addonTasks } from "./tasks.ts";\nexport default { run: { tasks: { ...addonTasks() } } };\n`;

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

const rejectsRunningCode = Effect.gen(function* rejectsRunningCode() {
  const failure = yield* settingsOf({
    "libs/core/package.json": `{ "name": "core" }`,
    "libs/core/vite.config.ts": `import { rules } from "./rules.ts";

export default { msch: { lint: { overrides: [{ files: ["src/**"], rules }] } } };
`,
  }).pipe(Effect.flip, Effect.catchDefect(Effect.succeed));
  expect(String(failure)).toContain("literal values");
});

const rejectsUnknownSets = Effect.gen(function* rejectsUnknownSets() {
  const failure = yield* settingsOf({
    "libs/core/package.json": `{ "name": "core" }`,
    "libs/core/vite.config.ts": `export default { msch: { lint: { overrides: [{ files: ["src/**"], use: ["missing"] }] } } };
`,
  }).pipe(Effect.flip, Effect.catchDefect(Effect.succeed));
  expect(String(failure)).toContain("missing");
});

const rejectsWeakening = Effect.fn("rejectsWeakening")(function* rejectsWeakening(lint: string) {
  const failure = yield* settingsOf({
    "libs/core/package.json": `{ "name": "core" }`,
    "libs/core/vite.config.ts": `export default { msch: { lint: ${lint} } };\n`,
  }).pipe(Effect.flip, Effect.catchDefect(Effect.succeed));
  expect(String(failure)).toContain("libs/core/vite.config.ts");
});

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

const leavesOutClaudeCodePlugins = Effect.gen(function* leavesOutClaudeCodePlugins() {
  const settings = yield* settingsOf({
    "apps/web/package.json": `{ "name": "web" }`,
    "libs/plugin/package.json": `{ "name": "plugin" }`,
    "libs/plugin/.claude-plugin/plugin.json": `{ "name": "plugin" }`,
    "libs/plugin/hooks/stop.ts": "export const stop = 1;\n",
  });
  expect(settings.members).toStrictEqual(["apps/web"]);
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
    "reads the article stores that a workspace declares with msch.text.use",
    () => readsArticleStores,
  );
  it.effect(
    "lists the source files a package exposes, following dist targets back to pack entries",
    () => listsPublicEntries,
  );
});

layer(fixtureLayer)("workspace settings refusals", (it) => {
  it.effect("rejects msch settings that need the file to run", () => rejectsRunningCode);
  it.effect("rejects a set the root does not define", () => rejectsUnknownSets);
  it.effect("rejects an override that turns a rule off", () =>
    rejectsWeakening(
      `{ overrides: [{ files: ["src/**"], rules: { "eslint/no-console": "off" } }] }`,
    ),
  );
  it.effect("rejects an override that lowers a rule to a warning", () =>
    rejectsWeakening(
      `{ overrides: [{ files: ["src/**"], rules: { "eslint/no-console": ["warn"] } }] }`,
    ),
  );
  it.effect("rejects files taken out of lint", () =>
    rejectsWeakening(`{ ignorePatterns: ["src/old/**"] }`),
  );
});
