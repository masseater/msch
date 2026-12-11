import { layer } from "@effect/vitest";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkOracles } from "./index.ts";

/** @hime5 msch.test.no-test-only-internal-modules.workspace-yaml */
const WORKSPACE_YAML = `packages:\n  - "libs/*"\n`;

/** @hime5 msch.test.no-test-only-internal-modules.oracle-config */
const ORACLE_CONFIG = `export default { msch: { oracles: true } };\n`;

/** @hime5 msch.test.no-test-only-internal-modules.slash-offset */
const SLASH_OFFSET = 1;

const unreachableFiles = Effect.fn("unreachableFiles")(function* unreachableFiles(
  entries: Readonly<Record<string, string>>,
) {
  const root = yield* directoryWith({
    "pnpm-workspace.yaml": WORKSPACE_YAML,
    ...entries,
  });
  const problems = yield* checkOracles(root);
  return pipe(
    problems,
    Arr.filter((problem) => problem.rule === "no-test-only-internal-modules"),
    Arr.map((problem) => Str.slice(root.length + SLASH_OFFSET)(problem.file)),
  );
});

layer(fixtureLayer)("no-test-only-internal-modules", (it) => {
  it.effect("rejects internal modules not reachable from declared public entries", () =>
    Effect.gen(function* rejectsUnreachableModules() {
      const found = yield* unreachableFiles({
        "libs/kit/package.json": `{ "name": "kit", "imports": { "#/*": "./src/*" }, "exports": { ".": "./src/index.ts" } }`,
        "libs/kit/vite.config.ts": ORACLE_CONFIG,
        "libs/kit/src/index.ts": `export { helper } from "#/core.ts";\n`,
        "libs/kit/src/core.ts": `export const helper = 1;\n`,
        "libs/kit/src/testonly.ts": `export const fixture = 2;\n`,
        "libs/kit/src/core.test.ts": `import { fixture } from "./testonly.ts";\nvoid fixture;\n`,
      });

      expect(found).toStrictEqual(["libs/kit/src/testonly.ts"]);
    }),
  );

  it.effect("accepts modules reachable through exports and bin entries", () =>
    Effect.gen(function* acceptsReachableModules() {
      const found = yield* unreachableFiles({
        "libs/kit/package.json": `{ "name": "kit", "exports": { ".": "./src/index.ts" }, "bin": { "kit": "./src/cli.ts" } }`,
        "libs/kit/vite.config.ts": ORACLE_CONFIG,
        "libs/kit/src/index.ts": `export { shared } from "./shared.ts";\n`,
        "libs/kit/src/cli.ts": `export { shared } from "./shared.ts";\n`,
        "libs/kit/src/shared.ts": `export const shared = 1;\n`,
      });

      expect(found).toStrictEqual([]);
    }),
  );

  it.effect(
    "rejects un-provenanced fixtures modules while allowing LICENSE-backed upstream corpora",
    () =>
      Effect.gen(function* requiresProvenanceForFixtures() {
        const found = yield* unreachableFiles({
          "libs/kit/package.json": `{ "name": "kit", "exports": { ".": "./src/index.ts" } }`,
          "libs/kit/vite.config.ts": ORACLE_CONFIG,
          "libs/kit/src/index.ts": `export const value = 1;\n`,
          "libs/kit/src/fixtures/hand-rolled.ts": `export const helper = 2;\n`,
          "libs/kit/src/fixtures/upstream/LICENSE": `MIT\n`,
          "libs/kit/src/fixtures/upstream/case.ts": `export const sample = 3;\n`,
        });

        expect(found).toStrictEqual(["libs/kit/src/fixtures/hand-rolled.ts"]);
      }),
  );
});
