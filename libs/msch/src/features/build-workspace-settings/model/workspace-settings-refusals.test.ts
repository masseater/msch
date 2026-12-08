import { layer } from "@effect/vitest";
import { fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { settingsOf } from "./workspace-settings.test.support.ts";

/**
 * Case where a lint override takes its rules from an import, which the literal-only settings reader
 * must refuse.
 * @hime5 msch.workspace-settings.test.rejects-running-code
 */
const rejectsRunningCode = Effect.gen(function* rejectsRunningCode() {
  const failure = yield* settingsOf({
    "libs/core/package.json": `{ "name": "core" }`,
    "libs/core/vite.config.ts": `import { rules } from "./rules.ts";

export default { msch: { lint: { overrides: [{ files: ["src/**"], rules }] } } };
`,
  }).pipe(Effect.flip, Effect.catchDefect(Effect.succeed));

  expect(String(failure)).toContain("literal values");
});

/**
 * Case where a dev dependency allowance names a set that does not exist.
 * @hime5 msch.workspace-settings.test.rejects-unknown-sets
 */
const rejectsUnknownSets = Effect.gen(function* rejectsUnknownSets() {
  const failure = yield* settingsOf({
    "libs/core/package.json": `{ "name": "core" }`,
    "libs/core/vite.config.ts": `export default { msch: { devDependencies: { "a reason": { use: ["missing"] } } } };
`,
  }).pipe(Effect.flip, Effect.catchDefect(Effect.succeed));

  expect(String(failure)).toContain("missing");
});

/**
 * Checks that a lint setting which weakens the preset is refused with the path of its config file.
 */
const rejectsWeakening = Effect.fn("rejectsWeakening")(function* rejectsWeakening(lint: string) {
  const failure = yield* settingsOf({
    "libs/core/package.json": `{ "name": "core" }`,
    "libs/core/vite.config.ts": `export default { msch: { lint: ${lint} } };\n`,
  }).pipe(Effect.flip, Effect.catchDefect(Effect.succeed));

  expect(String(failure)).toContain("libs/core/vite.config.ts");
});

/**
 * Checks that an architecture kind a directory may not declare is refused with the path of its
 * config file.
 */
const rejectsKind = Effect.fn("rejectsKind")(function* rejectsKind(
  directory: string,
  kind: string,
) {
  const failure = yield* settingsOf({
    [`${directory}/package.json`]: `{ "name": "core" }`,
    [`${directory}/vite.config.ts`]: `export default { msch: { kind: "${kind}" } };\n`,
  }).pipe(Effect.flip, Effect.catchDefect(Effect.succeed));

  expect(String(failure)).toContain(`${directory}/vite.config.ts`);
  expect(String(failure)).toContain("msch.kind");
});

layer(fixtureLayer)("workspace settings refusals", (it) => {
  it.effect("rejects a kind on an app, because every app uses vertical slices", () =>
    rejectsKind("apps/web", "vertical-slice-architecture"),
  );

  it.effect("rejects module-tree written out, because it is the default", () =>
    rejectsKind("libs/core", "module-tree"),
  );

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
});
