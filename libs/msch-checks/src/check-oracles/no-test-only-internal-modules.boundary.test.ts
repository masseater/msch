import { layer } from "@effect/vitest";
import { writeEntries } from "@r_masseater/msch-workspace/workspace";
import {
  FixtureFiles,
  directoryWith,
  fixtureLayer,
  gitRepositoryWith,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkOracles } from "./check-oracles.ts";

/** @hime5 msch.test.no-test-only-internal-modules.workspace-yaml */
const WORKSPACE_YAML = `packages:\n  - "libs/*"\n`;

/** @hime5 msch.test.no-test-only-internal-modules.oracle-config */
const ORACLE_CONFIG = `export default { presets: { oracles: true } };\n`;

/** @hime5 msch.test.no-test-only-internal-modules.slash-offset */
const SLASH_OFFSET = 1;

const unreachableIn = Effect.fn(function* unreachableIn(root: string) {
  const problems = yield* checkOracles(root);
  return pipe(
    problems,
    Arr.filter((problem) => problem.rule === "no-test-only-internal-modules"),
    Arr.map((problem) => Str.slice(root.length + SLASH_OFFSET)(problem.file)),
  );
});

const unreachableFiles = Effect.fn(function* unreachableFiles(
  entries: Readonly<Record<string, string>>,
) {
  const root = yield* directoryWith({
    "pnpm-workspace.yaml": WORKSPACE_YAML,
    ...entries,
  });
  return yield* unreachableIn(root);
});

/** @hime5 msch.test.no-test-only-internal-modules.stack-file */
const STACK_FILE = "libs/kit/alchemy.run.ts";

/** @hime5 msch.test.no-test-only-internal-modules.worker */
const WORKER: Readonly<Record<string, string>> = {
  "pnpm-workspace.yaml": WORKSPACE_YAML,
  "libs/kit/package.json": `{ "name": "kit", "exports": { ".": "./src/index.ts" } }`,
  "libs/kit/vite.config.ts": ORACLE_CONFIG,
  [STACK_FILE]: `import { Workers } from "@alchemy.run/cloudflare";\n\nexport const kit = Workers.Worker("kit", { main: "./src/worker.ts" });\n`,
  "libs/kit/src/index.ts": `export const value = 1;\n`,
  "libs/kit/src/worker.ts": `export const helper = 2;\n`,
};

/** @hime5 msch.test.no-test-only-internal-modules.judges-by-the-current-entries */
const judgesByTheCurrentEntries = Effect.gen(function* judgesByTheCurrentEntries() {
  const fixtures = yield* FixtureFiles;
  const root = yield* gitRepositoryWith(WORKER);
  yield* writeEntries(root);
  const deployed = yield* unreachableIn(root);
  yield* fixtures.writeFile(`${root}/${STACK_FILE}`, "export {};\n");
  const abandoned = yield* unreachableIn(root);

  expect(deployed).toStrictEqual([]);
  expect(abandoned).toStrictEqual(["libs/kit/src/worker.ts"]);
});

/** @hime5 msch.test.no-test-only-internal-modules.accepts-reachable */
const acceptsReachable = Effect.gen(function* acceptsReachable() {
  const found = yield* unreachableFiles({
    "libs/kit/package.json": `{ "name": "kit", "exports": { ".": "./src/index.ts" }, "bin": { "kit": "./src/cli.ts" } }`,
    "libs/kit/vite.config.ts": ORACLE_CONFIG,
    "libs/kit/src/index.ts": `export { shared } from "./shared.ts";\n`,
    "libs/kit/src/cli.ts": `export { shared } from "./shared.ts";\n`,
    "libs/kit/src/shared.ts": `export const shared = 1;\n`,
  });

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.no-test-only-internal-modules.reads-entry-patterns */
const readsEntryPatterns = Effect.gen(function* readsEntryPatterns() {
  const found = yield* unreachableFiles({
    "libs/kit/package.json": `{ "name": "kit", "private": true, "exports": { "./*": "./src/*/index.ts" } }`,
    "libs/kit/vite.config.ts": ORACLE_CONFIG,
    "libs/kit/src/parse/index.ts": `export { parse } from "./parse.ts";\n`,
    "libs/kit/src/parse/parse.ts": `export const parse = () => 1;\n`,
    "libs/kit/src/io/disk/index.ts": `export const disk = () => 2;\n`,
    "libs/kit/src/index.ts": `export const outside = 3;\n`,
    "libs/kit/src/parse/unused.ts": `export const unused = 4;\n`,
  });

  expect(found).toStrictEqual(["libs/kit/src/index.ts", "libs/kit/src/parse/unused.ts"]);
});

layer(fixtureLayer)("no-test-only-internal-modules", (it) => {
  it.effect(
    "takes every module that a pattern of the exports names as an entry",
    () => readsEntryPatterns,
  );

  it.effect(
    "rejects the former entry of a worker, although the entries recorded before still name it",
    () => judgesByTheCurrentEntries,
  );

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

  it.effect("accepts modules reachable through exports and bin entries", () => acceptsReachable);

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

layer(fixtureLayer)("the commands of a workspace", (it) => {
  it.effect("are entries of the modules that they import", () =>
    Effect.gen(function* acceptsCommandModules() {
      const found = yield* unreachableFiles({
        "libs/kit/package.json": `{ "name": "kit", "exports": { ".": "./src/index.ts" } }`,
        "libs/kit/vite.config.ts": `export default { presets: { oracles: true }, run: { tasks: { generate: "node bin/generate.ts" } } };\n`,
        "libs/kit/bin/generate.ts": `import { generate } from "../src/generate.ts";\n\ngenerate();\n`,
        "libs/kit/src/index.ts": `export const value = 1;\n`,
        "libs/kit/src/generate.ts": `export const generate = () => 2;\n`,
      });

      expect(found).toStrictEqual([]);
    }),
  );
});

layer(fixtureLayer)("the vite.config.ts of a workspace", (it) => {
  it.effect("is an entry of the modules that it imports or names by URL", () =>
    Effect.gen(function* acceptsConfigModules() {
      const found = yield* unreachableFiles({
        "libs/kit/package.json": `{ "name": "kit", "exports": { ".": "./src/index.ts" } }`,
        "libs/kit/vite.config.ts": `import { redirect } from "./src/redirect.ts";\n\nconst shim = new URL("./src/shim/index.ts", import.meta.url).pathname;\nconst elsewhere = new URL("./src/remote.ts", "https://example.com/");\n\nexport default { presets: { oracles: true }, plugins: [redirect(shim, elsewhere)] };\n`,
        "libs/kit/src/index.ts": `export const value = 1;\n`,
        "libs/kit/src/redirect.ts": `export const redirect = () => 2;\n`,
        "libs/kit/src/shim/index.ts": `export { shim } from "./shim.ts";\n`,
        "libs/kit/src/shim/shim.ts": `export const shim = 3;\n`,
        "libs/kit/src/remote.ts": `export const remote = 4;\n`,
      });

      expect(found).toStrictEqual(["libs/kit/src/remote.ts"]);
    }),
  );
});
