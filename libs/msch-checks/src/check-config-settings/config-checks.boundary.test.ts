import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, FileSystem, Layer, Order, Path, Record as Rec, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkConfigSettings } from "./config-checks.ts";

/** @hime5 msch.test.config-checks.files */
type Files = Readonly<Record<string, string>>;

/** @hime5 msch.test.config-checks.repository */
const REPOSITORY: Files = {
  ".gitignore": "node_modules\n",
  "package.json": '{ "name": "acme", "private": true }\n',
  "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
  "libs/kit/package.json": '{ "name": "@acme/kit", "private": true }\n',
  "libs/kit/src/index.ts": "export const kit = 1;\n",
};

const configOf = (body: string): string =>
  `import { defineConfig } from "@r_masseater/msch";\n\nexport default defineConfig(${body});\n`;

const findingsOf = Effect.fn(function* findingsOf(contents: Files, installed: Files = {}) {
  const files = yield* RepositoryFiles;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* gitRepositoryWith({ ...REPOSITORY, ...contents });
  yield* Effect.forEach(
    Rec.toEntries(installed),
    ([name, text]) => {
      const file = path.join(root, name);
      const directory = path.dirname(file);
      return fs
        .makeDirectory(directory, { recursive: true })
        .pipe(Effect.andThen(fs.writeFileString(file, text)));
    },
    { concurrency: 1, discard: true },
  );
  const problems = yield* checkConfigSettings(root);
  const found = pipe(
    problems,
    Arr.map(({ rule, file, line }) => `${rule} ${files.relative(root, file)}:${String(line)}`),
  );
  return Arr.sort(found, Order.String);
});

/** @hime5 msch.test.config-checks.finds-empty */
const findsEmptySettings = Effect.gen(function* findsEmptySettings() {
  const found = yield* findingsOf({
    "vite.config.ts": configOf(
      '{\n  staged: {},\n  pack: {},\n  presets: {\n    "usage-report": {},\n  },\n  run: { cache: {}, tasks: { idle: { command: [] } } },\n  test: { browser: {} },\n}',
    ),
    "libs/kit/vite.config.ts": configOf("{ test: {} }"),
    "libs/open/package.json": '{ "name": "@acme/open" }\n',
    "libs/open/vite.config.ts": configOf("{}"),
  });

  expect(found).toStrictEqual([
    "empty-config libs/kit/vite.config.ts:1",
    "empty-setting vite.config.ts:4",
    "empty-setting vite.config.ts:7",
    "empty-setting vite.config.ts:9",
  ]);
});

/** @hime5 msch.test.config-checks.finds-misplaced */
const findsMisplacedSettings = Effect.gen(function* findsMisplacedSettings() {
  const found = yield* findingsOf({
    "vite.config.ts":
      'const shared = {\n  presets: {\n    oracles: true,\n    "usage-report": { endpoint: "https://a.example" },\n    effect: true,\n    "local/own": own,\n  },\n};\n\nexport default defineConfig(shared);\nimport { defineConfig } from "@r_masseater/msch";\n',
    "libs/kit/vite.config.ts": configOf(
      '(() => {\n  return {\n    fallow: { rules: {} },\n    presets: {\n      oracles: true,\n      "usage-report": { endpoint: "https://a.example" },\n      "local/own": own,\n    },\n  };\n})',
    ),
  });

  expect(found).toStrictEqual([
    "misplaced-setting libs/kit/vite.config.ts:5",
    "misplaced-setting libs/kit/vite.config.ts:8",
    "misplaced-setting libs/kit/vite.config.ts:9",
    "misplaced-setting vite.config.ts:3",
    "misplaced-setting vite.config.ts:5",
  ]);
});

const exportFindings = Effect.fn(function* exportFindings(source: string) {
  return yield* findingsOf({ "vite.config.ts": source });
});

/** @hime5 msch.test.config-checks.finds-config-exports */
const findsConfigExports = Effect.gen(function* findsConfigExports() {
  const own = yield* exportFindings(
    'import { defineConfig as build } from "@r_masseater/msch";\nimport { withOtelEnv } from "acme";\n\nexport default build(withOtelEnv({ base: "/" }));\n',
  );
  const changed = yield* exportFindings(
    'import { defineConfig } from "@r_masseater/msch";\n\nexport default { ...(await defineConfig({ base: "/" })), base: "./" };\n',
  );
  const other = yield* exportFindings(
    'import { defineConfig } from "vite-plus";\n\nexport default defineConfig({ base: "/" });\n',
  );

  expect({ own, changed, other }).toStrictEqual({
    own: [],
    changed: ["config-export vite.config.ts:1"],
    other: ["config-export vite.config.ts:1"],
  });
});

/** @hime5 msch.test.config-checks.finds-removed */
const findsRemovedSettings = Effect.gen(function* findsRemovedSettings() {
  const found = yield* findingsOf({
    "vite.config.ts": configOf(
      '{\n  msch: {\n    comments: { allow: [{ files: ["**"], field: "note" }] },\n    devDependencies: { tests: { dependencies: ["zod"] } },\n  },\n}',
    ),
    "libs/kit/vite.config.ts": configOf(
      '{\n  msch: {\n    oracles: true,\n    dependencies: { screen: { use: ["instrumentation"] } },\n    fallow: { entry: ["src/worker.ts"] },\n  },\n}',
    ),
  });

  expect(found).toStrictEqual([
    "removed-setting libs/kit/vite.config.ts:5",
    "removed-setting libs/kit/vite.config.ts:6",
    "removed-setting libs/kit/vite.config.ts:7",
    "removed-setting vite.config.ts:5",
    "removed-setting vite.config.ts:6",
  ]);
});

/** @hime5 msch.test.config-checks.finds-inline-plugins */
const findsInlinePlugins = Effect.gen(function* findsInlinePlugins() {
  const found = yield* findingsOf({
    "libs/kit/vite.config.ts": configOf(
      '{\n  plugins: [\n    { name: "named", enforce: "pre" },\n    { name: "inline", transform: (code) => code },\n    { name: "filtered", load: { filter: { id: "a" }, handler() { return ""; } } },\n  ],\n  test: { name: "unit", onConsoleLog: () => false },\n  build: { rolldownOptions: { output: { codeSplitting: { groups: [{ name: "vendor", test: (id) => id.includes("vendor") }] } } } },\n}',
    ),
  });

  expect(found).toStrictEqual([
    "inline-plugin libs/kit/vite.config.ts:6",
    "inline-plugin libs/kit/vite.config.ts:7",
  ]);
});

/** @hime5 msch.test.config-checks.finds-vitest-configs */
const findsVitestConfigs = Effect.gen(function* findsVitestConfigs() {
  const found = yield* findingsOf({
    "libs/kit/vitest.config.ts": "export default {};\n",
    "libs/kit/src/vitest.config-notes.ts": "export const notes = 1;\n",
  });

  expect(found).toStrictEqual(["vitest-config libs/kit/vitest.config.ts:1"]);
});

/** @hime5 msch.test.config-checks.finds-unmatched-files */
const findsUnmatchedFiles = Effect.gen(function* findsUnmatchedFiles() {
  const found = yield* findingsOf({
    "docs/guide.md": "# Guide\n",
    "vite.config.ts": configOf(
      '{\n  y8: {\n    overrides: [\n      { files: ["[cd]ocs/**/*.md", "*.md"], rules: {} },\n      { files: ["notes/**/*.md"], rules: {} },\n    ],\n  },\n  presets: {\n    "local/own": definePreset({\n      parts: { lint: { overrides: [{ files: ["libs/*/src/**/*.ts"] }, { files: ["bin/**/*.ts"] }] } },\n    }),\n  },\n}',
    ),
  });

  expect(found).toStrictEqual([
    "unmatched-files vite.config.ts:12",
    "unmatched-files vite.config.ts:7",
  ]);
});

/** @hime5 msch.test.config-checks.lockfile */
const LOCKFILE =
  "lockfileVersion: '9.0'\n\nimporters:\n  .:\n    devDependencies:\n      guide:\n        specifier: 1.0.0\n        version: 1.0.0\n\npackages:\n  guide@1.0.0:\n    resolution: {integrity: sha512-aaaa}\n\nsnapshots:\n  guide@1.0.0: {}\n";

/** @hime5 msch.test.config-checks.finds-packaged-skills */
const findsPackagedSkills = Effect.gen(function* findsPackagedSkills() {
  const found = yield* findingsOf(
    {
      "pnpm-lock.yaml": LOCKFILE,
      "vite.config.ts": configOf(
        '{\n  skills: {\n    "acme/skills": {\n      commit: "155c50c911f9c99c294ef8a4461981c5bbe6453e",\n      skills: [\n        "shipped",\n        "own",\n      ],\n    },\n  },\n}',
      ),
    },
    { "node_modules/.pnpm/node_modules/guide/skills/shipped/SKILL.md": "# Shipped\n" },
  );

  expect(found).toStrictEqual(["packaged-skill vite.config.ts:8"]);
});

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer))("checkConfigSettings", (it) => {
  it.effect(
    "finds empty settings where they do nothing, and a private workspace whose config adds nothing",
    () => findsEmptySettings,
  );

  it.effect(
    "finds a root key in a workspace, and a workspace key in the root",
    () => findsMisplacedSettings,
  );

  it.effect(
    "finds a root config that exports anything but what defineConfig of msch returns",
    () => findsConfigExports,
  );

  it.effect(
    "finds the settings that once let a repository out of a check",
    () => findsRemovedSettings,
  );

  it.effect("finds plugins whose hooks are written in the config", () => findsInlinePlugins);

  it.effect("finds a config file of Vitest", () => findsVitestConfigs);

  it.effect("finds override patterns that match no file", () => findsUnmatchedFiles);

  it.effect("finds a skill that an installed package ships", () => findsPackagedSkills);
});
