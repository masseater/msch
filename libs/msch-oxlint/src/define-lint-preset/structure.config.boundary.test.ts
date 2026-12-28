import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { checkRepository } from "@r_masseater/wism";
import { Array as Arr, Effect, FileSystem, Path, Record as Rec, pipe } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { expect } from "vite-plus/test";

import { structureOf } from "./structure.config.ts";

type Run = ReturnType<typeof checkRepository>;

const lintTree = (
  tree: Readonly<Record<string, string>>,
  config: ReturnType<typeof structureOf>,
): Effect.Effect<
  readonly string[],
  Effect.Error<Run>,
  Effect.Services<Run> | ChildProcessSpawner.ChildProcessSpawner
> =>
  Effect.gen(function* fixture() {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* fileSystem.makeTempDirectoryScoped();
    yield* Effect.forEach(
      Rec.toEntries(tree),
      ([name, text]) =>
        Effect.gen(function* write() {
          const file = path.join(root, name);
          yield* fileSystem.makeDirectory(path.dirname(file), { recursive: true });
          yield* fileSystem.writeFileString(file, text);
        }),
      { concurrency: 1 },
    );
    yield* spawner.string(ChildProcess.make("git", ["init", "-q"], { cwd: root }));
    const outcome = yield* checkRepository({
      key: "wism",
      root,
      configFiles: [],
      settings: config,
      arguments: [],
    });
    return pipe(
      outcome.findings,
      Arr.map(({ rule, file }) => `${rule} ${file}`),
    );
  }).pipe(Effect.scoped);

/** @hime5 msch.test.structure-config.app-crate */
const APP_CRATE = {
  "apps/plugin/package.json": `{ "name": "plugin" }`,
  "apps/plugin/Cargo.toml": `[package]\nname = "plugin"\n`,
  "apps/plugin/src/build-command/index.ts": "export const build = 1;\n",
  "apps/plugin/src/lib.rs": "mod plugin;\n",
  "apps/plugin/src/plugin/mod.rs": "pub struct Plugin;\n",
};

/** @hime5 msch.test.structure-config.tool-crate */
const TOOL_CRATE = {
  "tools/cli/package.json": `{ "name": "cli" }`,
  "tools/cli/Cargo.toml": `[package]\nname = "cli"\n`,
  "tools/cli/src/main.rs": "mod app;\n",
  "tools/cli/src/app/mod.rs": "pub fn run() {}\n",
  "apps/plugin/package.json": `{ "name": "plugin" }`,
  "apps/plugin/src/features/run/index.ts": "export const run = 1;\n",
};

/** @hime5 msch.test.structure-config.checks-app-crate */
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

/** @hime5 msch.test.structure-config.checks-tool-crate */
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
    "structure/layered-tree apps/plugin/src/features",
    "structure/layered-tree tools/cli/src/app",
  ]);
});

/** @hime5 msch.test.structure-config.checks-ts-only */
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

/** @hime5 msch.test.structure-config.checks-packaged-plugin */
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
    "structure/placement libs/recorder/setup.ts",
    "structure/public-api libs/recorder/plugin.ts",
  ]);
});

/** @hime5 msch.test.structure-config.checks-skill-evals */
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

layer(nodeServices)("structureOf", (it) => {
  it.effect("lays out an app and the crate inside it as module trees", () => checksAppCrate);

  it.effect("reports a layer in an app and in a crate", () => checksToolCrate);

  it.effect("omits Rust and plugin module trees when a repository has none", () => checksTsOnly);

  it.effect(
    "lays out a plugin published to npm like a package that keeps plugin.ts at its root",
    () => checksPackagedPlugin,
  );

  it.effect("lets a skill keep its evals and the files they hand out", () => checksSkillEvals);
});
