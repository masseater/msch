import { layer } from "@effect/vitest";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { workspaceSettings } from "./run-workspace-settings.ts";

/** @hime5 msch.workspace-settings-refusals.test.workspace */
const WORKSPACE = "packages:\n  - apps/*\n  - libs/*\n";

const settingsOf = Effect.fn(function* settingsOf(files: Readonly<Record<string, string>>) {
  const root = yield* gitRepositoryWith({ "pnpm-workspace.yaml": WORKSPACE, ...files });
  return yield* Effect.promise(() => workspaceSettings({ root }));
});

/** @hime5 msch.workspace-settings.test.rejects-running-code */
const rejectsRunningCode = Effect.gen(function* rejectsRunningCode() {
  const failure = yield* settingsOf({
    "libs/core/package.json": `{ "name": "core" }`,
    "libs/core/vite.config.ts": `import { rules } from "./rules.ts";

export default { msch: { lint: { overrides: [{ files: ["src/**"], rules }] } } };
`,
  }).pipe(Effect.flip, Effect.catchDefect(Effect.succeed));

  expect(String(failure)).toContain("literal values");
});

/** @hime5 msch.workspace-settings.test.moved-settings */
const MOVED_SETTINGS = [
  ["a variable", "const kept = { oracles: true };\nexport default { msch: kept };\n"],
  ["a shorthand", "const msch = { oracles: true };\nexport default { msch };\n"],
  ["an import", 'import { kept } from "./kept.ts";\nexport default { msch: kept as object };\n'],
  ["a call", "export default defineConfig({ msch: keptIn(import.meta.dirname) });\n"],
  ["a spread", "export default { msch: { oracles: true, ...kept } };\n"],
] as const;

const rejectsMovedSettings = Effect.fn(function* rejectsMovedSettings(source: string) {
  const failure = yield* settingsOf({
    "libs/core/package.json": `{ "name": "core" }`,
    "libs/core/vite.config.ts": source,
  }).pipe(Effect.flip, Effect.catchDefect(Effect.succeed));

  expect(String(failure)).toContain("vite.config.ts: msch must be written with literal values");
});

/** @hime5 msch.workspace-settings.test.rejects-unknown-sets */
const rejectsUnknownSets = Effect.gen(function* rejectsUnknownSets() {
  const failure = yield* settingsOf({
    "libs/core/package.json": `{ "name": "core" }`,
    "libs/core/vite.config.ts": `export default { msch: { devDependencies: { "a reason": { use: ["missing"] } } } };
`,
  }).pipe(Effect.flip, Effect.catchDefect(Effect.succeed));

  expect(String(failure)).toContain("missing");
});

const rejectsWeakening = Effect.fn(function* rejectsWeakening(lint: string) {
  const failure = yield* settingsOf({
    "libs/core/package.json": `{ "name": "core" }`,
    "libs/core/vite.config.ts": `export default { msch: { lint: ${lint} } };\n`,
  }).pipe(Effect.flip, Effect.catchDefect(Effect.succeed));

  expect(String(failure)).toContain("libs/core/vite.config.ts");
});

layer(fixtureLayer)("workspace settings refusals", (it) => {
  it.effect("rejects msch settings that need the file to run", () => rejectsRunningCode);

  it.effect.each(MOVED_SETTINGS)("rejects msch settings taken from %s", ([, source]) =>
    rejectsMovedSettings(source),
  );

  it.effect("rejects a dependency set msch does not have", () => rejectsUnknownSets);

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

  it.effect("rejects msch.oracles set to false", () =>
    Effect.gen(function* rejectsOraclesFalse() {
      const failure = yield* settingsOf({
        "libs/core/package.json": `{ "name": "core" }`,
        "libs/core/vite.config.ts": `export default { msch: { oracles: false } };\n`,
      }).pipe(Effect.flip, Effect.catchDefect(Effect.succeed));

      expect(String(failure)).toContain("libs/core/vite.config.ts");
    }),
  );

  it.effect("rejects non-literal msch.oracles", () =>
    Effect.gen(function* rejectsNonLiteralOracles() {
      const failure = yield* settingsOf({
        "libs/core/package.json": `{ "name": "core" }`,
        "libs/core/vite.config.ts": `const enabled = true;\nexport default { msch: { oracles: enabled } };\n`,
      }).pipe(Effect.flip, Effect.catchDefect(Effect.succeed));

      expect(String(failure)).toContain("literal values");
    }),
  );
});
