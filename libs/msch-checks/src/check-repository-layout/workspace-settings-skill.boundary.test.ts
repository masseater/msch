import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { collectWorkspaceSettings } from "#/build-workspace-settings/index.ts";

import { checkTasks } from "./check-tasks/index.ts";

/** @hime5 msch.test.workspace-settings-skill.workspace */
const WORKSPACE = "packages:\n  - libs/*\n";

/** @hime5 msch.test.workspace-settings-skill.manifest */
const MANIFEST = '{ "name": "@acme/core", "version": "0.0.0", "type": "module" }\n';

/** @hime5 msch.test.workspace-settings-skill.literal-config */
const LITERAL_CONFIG = `import { lockedCache } from "@r_masseater/msch/locked-inputs";
import { defineConfig } from "vite-plus";

export default defineConfig({
  presets: {
    oracles: true,
    "published-library": { installSize: "20 MB" },
  },
  run: {
    tasks: {
      test: { command: "vp test run", cache: lockedCache() },
    },
  },
});
`;

const repositoryWith = Effect.fn(function* repositoryWith(config: string) {
  return yield* gitRepositoryWith({
    "pnpm-workspace.yaml": WORKSPACE,
    "libs/core/package.json": MANIFEST,
    "libs/core/src/index.ts": "export const core = 1;\n",
    "libs/core/vite.config.ts": config,
  });
});

const failureOf = Effect.fn(function* failureOf(config: string) {
  const root = yield* repositoryWith(config);
  const failure = yield* collectWorkspaceSettings({ root }).pipe(
    Effect.flip,
    Effect.catchDefect(Effect.succeed),
  );
  return String(failure);
});

/** @hime5 msch.test.workspace-settings-skill.reads-literal-settings */
const readsLiteralSettings = Effect.gen(function* readsLiteralSettings() {
  const root = yield* repositoryWith(LITERAL_CONFIG);
  const settings = yield* collectWorkspaceSettings({ root });

  expect(settings.lint.oracles).toStrictEqual(["libs/core"]);
  expect(settings.tasks.test).toStrictEqual(["@acme/core#test"]);
});

/** @hime5 msch.test.workspace-settings-skill.rejects-computed-presets */
const rejectsComputedPresets = Effect.gen(function* rejectsComputedPresets() {
  const failure = yield* failureOf(`const presets = { oracles: true } as const;

export default { presets };
`);

  expect(failure).toContain("literal values");
});

/** @hime5 msch.test.workspace-settings-skill.rejects-presets-turned-off */
const rejectsPresetsTurnedOff = Effect.gen(function* rejectsPresetsTurnedOff() {
  const failure = yield* failureOf("export default { presets: { oracles: false } };\n");

  expect(failure).toContain("libs/core/vite.config.ts");
});

const unlockedIn = Effect.fn(function* unlockedIn(config: string) {
  const files = yield* RepositoryFiles;
  const root = yield* repositoryWith(config);
  const problems = yield* checkTasks(root);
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

layer(fixtureLayer)("skill task: configure-msch-workspace", (it) => {
  it.effect(
    "reads the presets and tasks of a workspace without running its config",
    () => readsLiteralSettings,
  );

  it.effect("rejects presets held in a variable", () => rejectsComputedPresets);

  it.effect("rejects a preset turned off", () => rejectsPresetsTurnedOff);

  it.effect(
    "flags a test task whose cache inputs are written by hand",
    () => flagsHandWrittenInputs,
  );
});
