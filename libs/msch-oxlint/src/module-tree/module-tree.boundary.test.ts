import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { wism } from "@r_masseater/wism";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { structureOf } from "./module-tree.ts";

const lintTree = Effect.fn(function* lintTree(
  files: Readonly<Record<string, string>>,
  settings: ReturnType<typeof structureOf>,
) {
  const found = yield* lintFiles(wism(), { files, settings });
  return pipe(
    found,
    Arr.map(({ rule, file }) => `${rule} ${file}`),
  );
});

/** @hime5 msch.test.module-tree.app-crate */
const APP_CRATE = {
  "apps/plugin/package.json": `{ "name": "plugin" }`,
  "apps/plugin/Cargo.toml": `[package]\nname = "plugin"\n`,
  "apps/plugin/src/build-command/index.ts": "export const build = 1;\n",
  "apps/plugin/src/lib.rs": "mod plugin;\n",
  "apps/plugin/src/plugin/mod.rs": "pub struct Plugin;\n",
};

/** @hime5 msch.test.module-tree.tool-crate */
const TOOL_CRATE = {
  "tools/cli/package.json": `{ "name": "cli" }`,
  "tools/cli/Cargo.toml": `[package]\nname = "cli"\n`,
  "tools/cli/src/main.rs": "mod app;\n",
  "tools/cli/src/app/mod.rs": "pub fn run() {}\n",
  "apps/plugin/package.json": `{ "name": "plugin" }`,
  "apps/plugin/src/features/run/index.ts": "export const run = 1;\n",
};

/** @hime5 msch.test.module-tree.checks-app-crate */
const checksAppCrate = Effect.gen(function* appCrate() {
  const found = yield* lintTree(
    APP_CRATE,
    structureOf({
      members: ["apps/plugin"],
      plugins: [],
      packagedPlugins: [],
      crates: ["apps/plugin"],
      ignorePatterns: [],
    }),
  );

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.module-tree.checks-tool-crate */
const checksToolCrate = Effect.gen(function* toolCrate() {
  const found = yield* lintTree(
    TOOL_CRATE,
    structureOf({
      members: ["apps/plugin", "tools/cli"],
      plugins: [],
      packagedPlugins: [],
      crates: ["tools/cli"],
      ignorePatterns: [],
    }),
  );

  expect(found).toStrictEqual([
    "structure/layered-tree apps/plugin/src/features/run/index.ts",
    "structure/layered-tree tools/cli/src/app/mod.rs",
  ]);
});

/** @hime5 msch.test.module-tree.checks-ts-only */
const checksTsOnly = Effect.gen(function* tsOnly() {
  const found = yield* lintTree(
    {
      "libs/kit/package.json": `{ "name": "kit" }`,
      "libs/kit/src/parse/index.ts": "export const parse = 1;\n",
    },
    structureOf({
      members: ["libs/kit"],
      plugins: [],
      packagedPlugins: [],
      crates: [],
      ignorePatterns: [],
    }),
  );

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.module-tree.checks-packaged-plugin */
const checksPackagedPlugin = Effect.gen(function* packagedPlugin() {
  const found = yield* lintTree(
    {
      "libs/recorder/package.json": `{ "name": "recorder" }`,
      "libs/recorder/plugin.ts": `import { hook } from "./src/record/hook.ts";\nexport const plugin = hook;\n`,
      "libs/recorder/setup.ts": "export const setup = 1;\n",
      "libs/recorder/src/record/index.ts": `export { hook } from "./hook.ts";\n`,
      "libs/recorder/src/record/hook.ts": "export const hook = 1;\n",
    },
    structureOf({
      members: [],
      plugins: [],
      packagedPlugins: ["libs/recorder"],
      crates: [],
      ignorePatterns: [],
    }),
  );

  expect(found).toStrictEqual([
    "structure/public-api libs/recorder/plugin.ts",
    "structure/placement libs/recorder/setup.ts",
  ]);
});

/** @hime5 msch.test.module-tree.checks-skill-evals */
const checksSkillEvals = Effect.gen(function* skillEvals() {
  const found = yield* lintTree(
    {
      "libs/kit/package.json": `{ "name": "kit" }`,
      "libs/kit/src/parse/index.ts": "export const parse = 1;\n",
      "libs/kit/skills/run-checks/SKILL.md": "# run-checks\n",
      "libs/kit/skills/run-checks/evals/new-check/prompt.md": "Add a check to the kit.\n",
      "libs/kit/skills/run-checks/evals/new-check/start/rules.ts": "export const rules = 1;\n",
      "libs/kit/skills/run-checks/tasks/new-check.md": "Add a check to the kit.\n",
    },
    structureOf({
      members: ["libs/kit"],
      plugins: [],
      packagedPlugins: [],
      crates: [],
      ignorePatterns: [],
    }),
  );

  expect(found).toStrictEqual([
    "structure/placement libs/kit/skills/run-checks/tasks/new-check.md",
  ]);
});

/** @hime5 msch.test.module-tree.checks-colocation */
const checksColocation = Effect.gen(function* colocated() {
  const found = yield* lintTree(
    {
      "libs/kit/package.json": `{ "name": "kit", "imports": { "#/*": "./src/*" }, "exports": { "./run": "./src/run/index.ts" } }`,
      "libs/kit/src/parse/index.ts": `export { parse } from "./parse.ts";\n`,
      "libs/kit/src/parse/parse.ts": "export const parse = (): string => 'parsed';\n",
      "libs/kit/src/run/index.ts": `export { run } from "./run.ts";\n`,
      "libs/kit/src/run/run.ts": `import { parse } from "#/parse/index.ts";\nexport const run = (): string => parse();\n`,
    },
    structureOf({
      members: ["libs/kit"],
      plugins: [],
      packagedPlugins: [],
      crates: [],
      ignorePatterns: [],
    }),
  );

  expect(found).toStrictEqual(["structure/module-lca libs/kit/src/parse/index.ts"]);
});

/** @hime5 msch.test.module-tree.checks-skills-only */
const checksSkillsOnly = Effect.gen(function* skillsOnly() {
  const found = yield* lintTree(
    { "skills/run-checks/SKILL.md": "# run-checks\n" },
    structureOf({
      members: [],
      plugins: [],
      packagedPlugins: [],
      crates: [],
      ignorePatterns: [],
    }),
  );

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.module-tree.splits-mod */
const splitsMod = Effect.gen(function* splitMod() {
  const found = yield* lintTree(
    {
      "plugins/mod/package.json": `{ "name": "mod" }`,
      "plugins/mod/hooks/hooks.json": `{ "modules": ["./register.ts"] }`,
      "plugins/mod/hooks/register.ts": `import { trim } from "./output/index.js";\nimport { parse } from "./shell/index.js";\nexport const register = [trim, parse];\n`,
      "plugins/mod/hooks/output/index.ts": `export { trim } from "./trim.js";\n`,
      "plugins/mod/hooks/output/trim.ts": `import { parse } from "../shell/index.js";\nexport const trim = parse;\n`,
      "plugins/mod/hooks/shell/index.ts": `export { parse } from "./parse.js";\n`,
      "plugins/mod/hooks/shell/parse.ts": "export const parse = 1;\n",
    },
    structureOf({
      members: [],
      plugins: ["plugins/mod"],
      packagedPlugins: [],
      crates: [],
      ignorePatterns: [],
    }),
  );

  expect(found).toStrictEqual([]);
});

layer(nodeServices)("structureOf", (it) => {
  it.effect("lays out an app and the crate inside it as module trees", () => checksAppCrate);

  it.effect("reports a layer in an app and in a crate", () => checksToolCrate);

  it.effect("omits Rust and plugin module trees when a repository has none", () => checksTsOnly);

  it.effect(
    "lays out a plugin published to npm like a package that keeps plugin.ts at its root",
    () => checksPackagedPlugin,
  );

  it.effect("reports a module that only one other module uses", () => checksColocation);

  it.effect("places nothing in a repository without a module tree", () => checksSkillsOnly);

  it.effect("lets a skill keep its evals and the files they hand out", () => checksSkillEvals);

  it.effect(
    "lets the files of a mod sit in directories that import each other by parent relative paths",
    () => splitsMod,
  );
});
