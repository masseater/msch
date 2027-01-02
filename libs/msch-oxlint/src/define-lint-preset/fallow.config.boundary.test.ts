import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Layer,
  Path,
  Schema,
  Stream,
  String as Str,
  pipe,
} from "effect";
import { ChildProcess } from "effect/process";
import { expect } from "vite-plus/test";

import { boundariesOf, fallowOf } from "./fallow.config.ts";
import type { FallowConfig } from "./fallow.config.ts";

const workspacePackage = (name: string): string =>
  `{ "name": "${name}", "private": true, "type": "module", "exports": { ".": "./src/index.ts" } }`;

/** @hime5 msch.test.fallow-config.sample-source */
const SAMPLE_SOURCE = "export const sample = 1;\n";

/** @hime5 msch.test.fallow-config.fixture */
const FIXTURE: Readonly<Record<string, string>> = {
  "package.json": '{ "name": "fixture-root", "private": true, "type": "module" }',
  "pnpm-workspace.yaml": "packages:\n  - apps/*\n  - libs/*\n  - tools/*\n  - infra/*\n",
  "apps/sample/package.json": workspacePackage("apps-sample"),
  "apps/sample/src/index.ts": SAMPLE_SOURCE,
  "tools/sample/package.json": workspacePackage("tools-sample"),
  "tools/sample/src/index.ts": SAMPLE_SOURCE,
  "infra/sample/package.json": workspacePackage("infra-sample"),
  "infra/sample/src/index.ts": SAMPLE_SOURCE,
  "libs/fixture/package.json": workspacePackage("fixture"),
  "libs/fixture/src/index.ts":
    'import { used } from "./values.ts";\nimport { fixtureValue } from "./values.test.fixture.ts";\nexport const answer = used + fixtureValue;\n',
  "libs/fixture/src/values.ts":
    "export const used = 1;\nexport const onlyForTests = 2;\n/** @internal */\nexport const internalOnlyForTests = 5;\n",
  "libs/fixture/src/helper.ts": "export const testHelper = 3;\n",
  "libs/fixture/src/values.test.fixture.ts": "export const fixtureValue = 4;\n",
  "libs/fixture/src/values.test.ts":
    'import { internalOnlyForTests, onlyForTests } from "./values.ts";\nimport { testHelper } from "./helper.ts";\nexport const sum = onlyForTests + internalOnlyForTests + testHelper;\n',
};

/** @hime5 msch.test.fallow-config.repository-fallow */
const REPOSITORY_FALLOW = boundariesOf([
  "apps/sample",
  "tools/sample",
  "infra/sample",
  "libs/fixture",
]);

const writeConfig = Effect.fn(function* writeConfig(root: string, own: FallowConfig) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const config = path.join(root, "fallow.config.json");
  const files = yield* fs.readDirectory(root, { recursive: true });
  const text = yield* Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown))(
    fallowOf(files, [own]),
  );
  yield* fs.writeFileString(config, text);
  return config;
});

const findingsOf = Effect.fn(function* findingsOf(
  root: string,
  args: readonly string[],
  own: FallowConfig = REPOSITORY_FALLOW,
) {
  const path = yield* Path.Path;
  const repository = path.resolve(import.meta.dirname, "..", "..", "..", "..");
  const fallow = path.join(repository, "node_modules", ".bin", "fallow");
  const config = yield* writeConfig(root, own);
  const handle = yield* ChildProcess.make(fallow, [
    ...args,
    "--root",
    root,
    "--config",
    config,
    "--quiet",
    "--format",
    "compact",
  ]);
  const output = yield* handle.stdout.pipe(Stream.decodeText(), Stream.mkString);
  return Str.split(output, "\n");
});

const boundaryViolationsOf = Effect.fn(function* boundaryViolationsOf(
  root: string,
  own: FallowConfig,
) {
  const found = yield* findingsOf(root, ["architecture", "--no-production"], own);
  return pipe(found, Arr.filter(Str.startsWith("boundary-violation:")));
});

/** @hime5 msch.test.fallow-config.flags-code-only-tests-use */
const flagsCodeOnlyTestsUse = Effect.gen(function* flagsCodeOnlyTestsUse() {
  const root = yield* directoryWith(FIXTURE);
  const production = yield* findingsOf(root, ["dead-code"]);

  expect(production).toStrictEqual(
    expect.arrayContaining([
      "unused-file:libs/fixture/src/helper.ts",
      "unused-export:libs/fixture/src/values.ts:2:onlyForTests",
      "unused-export:libs/fixture/src/values.ts:4:internalOnlyForTests",
    ]),
  );

  const violations = yield* boundaryViolationsOf(root, REPOSITORY_FALLOW);

  expect(violations).toStrictEqual([
    "boundary-violation:libs/fixture/src/index.ts:2:libs/fixture/src/index.ts -> libs/fixture/src/values.test.fixture.ts (libs -> tests)",
  ]);
});

/** @hime5 msch.test.fallow-config.plugin-fixture */
const PLUGIN_FIXTURE: Readonly<Record<string, string>> = {
  "package.json":
    '{ "name": "plugins", "private": true, "type": "module", "devDependencies": { "@r_masseater/agent-effect-plugins": "1.0.0", "vite-plus": "1.0.0" } }',
  "vite.config.ts":
    'import { defineConfig } from "vite-plus";\nexport default defineConfig({ test: { projects: [{ test: { name: "root", include: ["src/**/*.test.ts"] } }] } });\n',
  "plugins/sample/hooks/values.test.ts": SAMPLE_SOURCE,
};

/** @hime5 msch.test.fallow-config.keeps-plugin-tests */
const keepsPluginTests = Effect.gen(function* keepsPluginTests() {
  const root = yield* directoryWith(PLUGIN_FIXTURE);
  const found = yield* findingsOf(root, ["dead-code", "--no-production"]);

  expect(found).not.toContain("unused-file:plugins/sample/hooks/values.test.ts");
});

/** @hime5 msch.test.fallow-config.plugin-files-fixture */
const PLUGIN_FILES_FIXTURE: Readonly<Record<string, string>> = {
  "package.json": '{ "name": "fixture-root", "private": true, "type": "module" }',
  "pnpm-workspace.yaml": "packages:\n  - plugins/*\n",
  "plugins/sample/package.json":
    '{ "name": "sample-plugin", "private": true, "type": "module", "dependencies": { "@r_masseater/agent-effect-plugins": "1.0.0" } }',
  "plugins/sample/plugin.ts":
    'import { definePlugin } from "@r_masseater/agent-effect-plugins";\nimport { atom } from "claude-code";\nexport const plugin = definePlugin(atom);\n',
  "plugins/sample/.claude-plugin/types/claude-code.d.ts": SAMPLE_SOURCE,
  "plugins/sample/hooks/generated/start.js": SAMPLE_SOURCE,
  "plugins/sample/hooks/unused.js": SAMPLE_SOURCE,
  "plugins/sample/skills/draw/assets/template.ts": SAMPLE_SOURCE,
};

/** @hime5 msch.test.fallow-config.passes-over-plugin-files */
const passesOverPluginFiles = Effect.gen(function* passesOverPluginFiles() {
  const root = yield* directoryWith(PLUGIN_FILES_FIXTURE);
  const found = yield* findingsOf(root, ["dead-code", "--no-production"], {});

  const inPlugin = pipe(found, Arr.filter(Str.includes("plugins/sample/")));

  expect(inPlugin).toStrictEqual(["unused-file:plugins/sample/hooks/unused.js"]);
});

/** @hime5 msch.test.fallow-config.published-fixture */
const PUBLISHED_FIXTURE = "node_modules/.pnpm/fixture@1.0.0/node_modules/fixture";

/** @hime5 msch.test.fallow-config.plugin-boundary-fixture */
const PLUGIN_BOUNDARY_FIXTURE: Readonly<Record<string, string>> = {
  "package.json": '{ "name": "fixture-root", "private": true, "type": "module" }',
  "pnpm-workspace.yaml": "packages:\n  - libs/*\n  - plugins/*\n",
  "libs/fixture/package.json": workspacePackage("fixture"),
  "libs/fixture/src/index.ts": SAMPLE_SOURCE,
  [`${PUBLISHED_FIXTURE}/package.json`]:
    '{ "name": "fixture", "version": "1.0.0", "type": "module", "exports": { ".": "./dist/index.mjs" } }',
  [`${PUBLISHED_FIXTURE}/dist/index.mjs`]: SAMPLE_SOURCE,
  "plugins/other/package.json": workspacePackage("other-plugin"),
  "plugins/other/src/index.ts": SAMPLE_SOURCE,
  "plugins/sample/package.json":
    '{ "name": "sample-plugin", "private": true, "type": "module", "dependencies": { "fixture": "1.0.0" } }',
  "plugins/sample/plugin.ts":
    'import { sample } from "fixture";\nimport { sample as other } from "../other/src/index.ts";\nexport const plugin = sample + other;\n',
};

/** @hime5 msch.test.fallow-config.lets-plugins-use-libs */
const letsPluginsUseLibs = Effect.gen(function* letsPluginsUseLibs() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* directoryWith(PLUGIN_BOUNDARY_FIXTURE);
  const installed = path.join(root, "plugins/sample/node_modules");
  yield* fs.makeDirectory(installed);
  yield* fs.symlink(path.join(root, PUBLISHED_FIXTURE), path.join(installed, "fixture"));
  const violations = yield* boundaryViolationsOf(
    root,
    boundariesOf(["libs/fixture", "plugins/other", "plugins/sample"]),
  );

  expect(violations).toStrictEqual([
    "boundary-violation:plugins/sample/plugin.ts:2:plugins/sample/plugin.ts -> plugins/other/src/index.ts (plugins/sample -> plugins/other)",
  ]);
});

/** @hime5 msch.test.fallow-config.entries-fixture */
const ENTRIES_FIXTURE: Readonly<Record<string, string>> = {
  "package.json": '{ "name": "fixture-root", "private": true, "type": "module" }',
  "pnpm-workspace.yaml": "packages:\n  - apps/*\n",
  ".github/shared-actions/setup/action.yml": "name: setup\n",
  ".github/shared-actions/setup/setup.ts": SAMPLE_SOURCE,
  "apps/web/package.json":
    '{ "name": "web", "private": true, "type": "module", "scripts": { "grammar": "langium generate" }, "dependencies": { "used-by-task": "1.0.0", "idle": "1.0.0" }, "devDependencies": { "alchemy": "2.0.0", "auth": "1.0.0", "drizzle-kit": "1.0.0", "@remotion/cli": "4.0.0", "langium": "4.0.0" } }',
  "apps/web/node_modules/langium/package.json":
    '{ "name": "langium", "version": "4.0.0", "bin": { "langium": "./cli.js" } }',
  "apps/web/alchemy.run.ts": SAMPLE_SOURCE,
  "apps/web/site.worker.ts": SAMPLE_SOURCE,
  "apps/web/auth.config.ts": SAMPLE_SOURCE,
  "apps/web/drizzle.local.config.ts": SAMPLE_SOURCE,
  "apps/web/src/index.ts": SAMPLE_SOURCE,
  "apps/web/src/idle.ts": SAMPLE_SOURCE,
};

/** @hime5 msch.test.fallow-config.knows-framework-entries */
const knowsFrameworkEntries = Effect.gen(function* knowsFrameworkEntries() {
  const root = yield* directoryWith(ENTRIES_FIXTURE);
  const found = yield* findingsOf(root, ["dead-code"], {
    workspaces: { settings: { "apps/web": { ignoreDependencies: ["used-by-task"] } } },
  });

  const reported = pipe(
    found,
    Arr.filter((line) => Str.startsWith("unused-")(line)),
  );

  expect(reported).toStrictEqual([
    "unused-file:apps/web/src/idle.ts",
    "unused-dep:apps/web/package.json:1:idle,caveat=incomplete-peer-dependencies",
  ]);
});

/** @hime5 msch.test.fallow-config.sparse-fixture */
const SPARSE_FIXTURE: Readonly<Record<string, string>> = {
  ...FIXTURE,
  "libs/fixture/src/generated/table.ts": SAMPLE_SOURCE,
  "CHANGELOG.md": "# Changelog\n",
};

/** @hime5 msch.test.fallow-config.names-no-absent-files */
const namesNoAbsentFiles = Effect.gen(function* namesNoAbsentFiles() {
  const fs = yield* FileSystem.FileSystem;
  const root = yield* directoryWith(SPARSE_FIXTURE);
  const files = yield* fs.readDirectory(root, { recursive: true });

  expect(fallowOf(files, [])).toMatchObject({
    ignoreDependencies: ["@effect/language-service"],
    ignorePatterns: [],
    ignoreExports: [{ file: "**/generated/**", exports: ["*"] }],
    overrides: [{ files: ["**/generated/**"] }],
    health: { ignore: ["**/generated/**"] },
    duplication: { ignore: ["**/generated/**"] },
  });
});

/** @hime5 msch.test.fallow-config.fallow-timeout */
const FALLOW_TIMEOUT = 60_000;

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("fallowOf", (it) => {
  it.effect(
    "the fallow preset with a tests zone flags code that only tests use or that production takes from tests",
    () => flagsCodeOnlyTestsUse,
    FALLOW_TIMEOUT,
  );

  it.effect(
    "the files that Alchemy, Better Auth, drizzle-kit, Remotion and the shared actions start are entry points, and a dependency that a script or the derived settings name is used",
    () => knowsFrameworkEntries,
    FALLOW_TIMEOUT,
  );

  it.effect(
    "the tests of plugins are entry points, though the root Vitest projects do not list them",
    () => keepsPluginTests,
    FALLOW_TIMEOUT,
  );

  it.effect(
    "a plugin may use the published version of a package of libs, which fallow resolves to the workspace, but not another plugin",
    () => letsPluginsUseLibs,
    FALLOW_TIMEOUT,
  );

  it.effect(
    "the bundled hooks of a plugin, the assets of a skill and the claude-code module that Claude Code provides are no findings",
    () => passesOverPluginFiles,
    FALLOW_TIMEOUT,
  );

  it.effect(
    "leaves out the files that no file of the repository matches, since fallow reports a setting without effect",
    () => namesNoAbsentFiles,
  );
});
