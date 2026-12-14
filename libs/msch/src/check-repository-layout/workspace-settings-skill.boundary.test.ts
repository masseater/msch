import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Record as Rec, pipe } from "effect";
import { expect } from "vite-plus/test";

import { workspaceSettings } from "#/build-workspace-settings/index.ts";

import { checkUnlockedTasks } from "./unlocked-tasks.ts";

/** @hime5 msch.test.workspace-settings-skill.workspace */
const WORKSPACE = "packages:\n  - libs/*\n";

/** @hime5 msch.test.workspace-settings-skill.manifest */
const MANIFEST = '{ "name": "@acme/core", "version": "0.0.0", "type": "module" }\n';

/** @hime5 msch.test.workspace-settings-skill.literal-config */
const LITERAL_CONFIG = `import { LOCKED } from "@r_masseater/msch/locked-inputs";
import { defineConfig } from "vite-plus";

export default defineConfig({
  msch: {
    oracles: true,
    publish: { installSize: "20 MB" },
    lint: {
      overrides: [{ files: ["src/**/*.ts"], rules: { "eslint/no-console": "error" } }],
    },
    devDependencies: {
      "traces the test runs": { use: ["instrumentation"] },
    },
  },
  run: {
    tasks: {
      test: { command: "vp test run", cache: LOCKED },
    },
  },
});
`;

const repositoryWith = Effect.fn("repositoryWith")(function* repositoryWith(config: string) {
  return yield* gitRepositoryWith({
    "pnpm-workspace.yaml": WORKSPACE,
    "libs/core/package.json": MANIFEST,
    "libs/core/src/index.ts": "export const core = 1;\n",
    "libs/core/vite.config.ts": config,
  });
});

const failureOf = Effect.fn("failureOf")(function* failureOf(config: string) {
  const root = yield* repositoryWith(config);
  const failure = yield* Effect.promise(() => workspaceSettings({ root })).pipe(
    Effect.flip,
    Effect.catchDefect(Effect.succeed),
  );
  return String(failure);
});

/** @hime5 msch.test.workspace-settings-skill.reads-literal-settings */
const readsLiteralSettings = Effect.gen(function* readsLiteralSettings() {
  const root = yield* repositoryWith(LITERAL_CONFIG);
  const settings = yield* Effect.promise(() => workspaceSettings({ root }));

  expect(settings.lint.overrides).toStrictEqual([
    { files: ["libs/core/src/**/*.ts"], rules: { "eslint/no-console": "error" } },
  ]);
  expect(settings.lint.oracles).toStrictEqual(["libs/core"]);
  expect(Rec.keys(settings.devDependencies)).toStrictEqual(["libs/core: traces the test runs"]);
  expect(settings.tasks.test).toStrictEqual(["@acme/core#test"]);
});

/** @hime5 msch.test.workspace-settings-skill.rejects-computed-rules */
const rejectsComputedRules = Effect.gen(function* rejectsComputedRules() {
  const failure = yield* failureOf(`const rules = { "eslint/no-console": "error" } as const;

export default { msch: { lint: { overrides: [{ files: ["src/**"], rules }] } } };
`);

  expect(failure).toContain("literal values");
});

/** @hime5 msch.test.workspace-settings-skill.rejects-rules-turned-off */
const rejectsRulesTurnedOff = Effect.gen(function* rejectsRulesTurnedOff() {
  const failure = yield* failureOf(
    `export default { msch: { lint: { overrides: [{ files: ["src/**"], rules: { "eslint/no-console": "off" } }] } } };\n`,
  );

  expect(failure).toContain("libs/core/vite.config.ts");
});

const unlockedIn = Effect.fn("unlockedIn")(function* unlockedIn(config: string) {
  const files = yield* RepositoryFiles;
  const root = yield* repositoryWith(config);
  const problems = yield* checkUnlockedTasks(root);
  return pipe(
    problems,
    Arr.map(({ file, rule }) => `${rule} ${files.relative(root, file)}`),
  );
});

/** @hime5 msch.test.workspace-settings-skill.flags-hand-written-inputs */
const flagsHandWrittenInputs = Effect.gen(function* flagsHandWrittenInputs() {
  const locked = yield* unlockedIn(LITERAL_CONFIG);
  const handWritten = yield* unlockedIn(`export default {
  run: { tasks: { test: { command: "vp test run", cache: { input: ["src/**"] } } } },
};
`);

  expect(locked).toStrictEqual([]);
  expect(handWritten).toStrictEqual(["unlocked-task libs/core/vite.config.ts"]);
});

layer(fixtureLayer)("msch block of a workspace vite.config.ts", (it) => {
  it.effect(
    "reads literal settings and prefixes their files with the workspace",
    () => readsLiteralSettings,
  );

  it.effect("rejects rules held in a variable", () => rejectsComputedRules);

  it.effect("rejects an override that turns a rule off", () => rejectsRulesTurnedOff);

  it.effect(
    "flags a test task whose cache inputs are written by hand",
    () => flagsHandWrittenInputs,
  );
});
