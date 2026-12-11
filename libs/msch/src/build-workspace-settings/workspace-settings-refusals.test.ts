import { layer } from "@effect/vitest";
import { fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { settingsOf } from "./workspace-settings.test.support.ts";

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

/** @hime5 msch.workspace-settings.test.rejects-unknown-sets */
const rejectsUnknownSets = Effect.gen(function* rejectsUnknownSets() {
  const failure = yield* settingsOf({
    "libs/core/package.json": `{ "name": "core" }`,
    "libs/core/vite.config.ts": `export default { msch: { devDependencies: { "a reason": { use: ["missing"] } } } };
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

layer(fixtureLayer)("workspace settings refusals", (it) => {
  it.effect("rejects msch settings that need the file to run", () => rejectsRunningCode);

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
