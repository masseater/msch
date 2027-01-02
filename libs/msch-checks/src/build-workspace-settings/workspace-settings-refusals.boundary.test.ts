import { layer } from "@effect/vitest";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { collectWorkspaceSettings } from "./workspace-settings.ts";

/** @hime5 msch.workspace-settings-refusals.test.workspace */
const WORKSPACE = "packages:\n  - apps/*\n  - libs/*\n";

const settingsOf = Effect.fn(function* settingsOf(files: Readonly<Record<string, string>>) {
  const root = yield* gitRepositoryWith({ "pnpm-workspace.yaml": WORKSPACE, ...files });
  return yield* collectWorkspaceSettings({ root });
});

/** @hime5 msch.workspace-settings.test.rejects-running-code */
const rejectsRunningCode = Effect.gen(function* rejectsRunningCode() {
  const failure = yield* settingsOf({
    "libs/core/package.json": `{ "name": "core" }`,
    "libs/core/vite.config.ts": `import { rules } from "./rules.ts";

export default { presets: { oracles: rules } };
`,
  }).pipe(Effect.flip, Effect.catchDefect(Effect.succeed));

  expect(String(failure)).toContain("literal values");
});

/** @hime5 msch.workspace-settings.test.moved-settings */
const MOVED_SETTINGS = [
  ["a variable", "const kept = { oracles: true };\nexport default { presets: kept };\n"],
  ["a shorthand", "const presets = { oracles: true };\nexport default { presets };\n"],
  ["an import", 'import { kept } from "./kept.ts";\nexport default { presets: kept as object };\n'],
  ["a call", "export default defineConfig({ presets: keptIn(import.meta.dirname) });\n"],
  ["a spread", "export default { presets: { oracles: true, ...kept } };\n"],
] as const;

const rejectsMovedSettings = Effect.fn(function* rejectsMovedSettings(source: string) {
  const failure = yield* settingsOf({
    "libs/core/package.json": `{ "name": "core" }`,
    "libs/core/vite.config.ts": source,
  }).pipe(Effect.flip, Effect.catchDefect(Effect.succeed));

  expect(String(failure)).toContain("vite.config.ts: presets must be written with literal values");
});

layer(fixtureLayer)("workspace settings refusals", (it) => {
  it.effect("rejects presets that need the file to run", () => rejectsRunningCode);

  it.effect.each(MOVED_SETTINGS)("rejects presets taken from %s", ([, source]) =>
    rejectsMovedSettings(source),
  );

  it.effect("rejects the oracles preset set to false", () =>
    Effect.gen(function* rejectsOraclesFalse() {
      const failure = yield* settingsOf({
        "libs/core/package.json": `{ "name": "core" }`,
        "libs/core/vite.config.ts": `export default { presets: { oracles: false } };\n`,
      }).pipe(Effect.flip, Effect.catchDefect(Effect.succeed));

      expect(String(failure)).toContain("libs/core/vite.config.ts");
    }),
  );

  it.effect("rejects a computed oracles preset", () =>
    Effect.gen(function* rejectsNonLiteralOracles() {
      const failure = yield* settingsOf({
        "libs/core/package.json": `{ "name": "core" }`,
        "libs/core/vite.config.ts": `const enabled = true;\nexport default { presets: { oracles: enabled } };\n`,
      }).pipe(Effect.flip, Effect.catchDefect(Effect.succeed));

      expect(String(failure)).toContain("literal values");
    }),
  );
});
