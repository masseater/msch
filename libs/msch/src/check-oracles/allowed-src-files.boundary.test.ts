import { layer } from "@effect/vitest";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkOracles } from "./index.ts";

/** @hime5 msch.test.allowed-src-files.workspace-yaml */
const WORKSPACE_YAML = `packages:\n  - "libs/*"\n`;

/** @hime5 msch.test.allowed-src-files.oracle-config */
const ORACLE_CONFIG = `export default { msch: { oracles: true } };\n`;

/** @hime5 msch.test.allowed-src-files.slash-offset */
const SLASH_OFFSET = 1;

const rulesAndFiles = Effect.fn("rulesAndFiles")(function* rulesAndFiles(
  entries: Readonly<Record<string, string>>,
) {
  const root = yield* directoryWith({
    "pnpm-workspace.yaml": WORKSPACE_YAML,
    ...entries,
  });
  const problems = yield* checkOracles(root);
  return pipe(
    problems,
    Arr.filter((problem) => problem.rule === "allowed-src-files"),
    Arr.map((problem) => `${problem.rule}:${Str.slice(root.length + SLASH_OFFSET)(problem.file)}`),
  );
});

/** @hime5 msch.test.allowed-src-files.three-kinds */
const allowsThreeKindsAndRejectsHelpers = Effect.gen(function* allowsThreeKindsAndRejectsHelpers() {
  const found = yield* rulesAndFiles({
    "libs/kit/package.json": `{ "name": "kit", "exports": { ".": "./src/index.ts" } }`,
    "libs/kit/vite.config.ts": ORACLE_CONFIG,
    "libs/kit/src/index.ts": `export const value = 1;\n`,
    "libs/kit/src/index.test.ts": `export {};\n`,
    "libs/kit/src/index.boundary.test.ts": `export {};\n`,
    "libs/kit/src/index.test.fixture.ts": `export const fixture = 1;\n`,
    "libs/kit/src/index.test.fixture.tsx": `export const badFixture = 1;\n`,
    "libs/kit/src/vite.d.ts": `declare module "vite" {}\n`,
    "libs/kit/src/index.test.support.ts": `export const helper = 1;\n`,
    "libs/kit/src/extra.spec.ts": `export const spec = 1;\n`,
    "libs/kit/src/api.server.ts": `export const api = 1;\n`,
  });

  expect(found).toStrictEqual([
    "allowed-src-files:libs/kit/src/api.server.ts",
    "allowed-src-files:libs/kit/src/extra.spec.ts",
    "allowed-src-files:libs/kit/src/index.test.fixture.tsx",
    "allowed-src-files:libs/kit/src/index.test.support.ts",
  ]);
});

/** @hime5 msch.test.allowed-src-files.plover-server */
const allowsServerWithPlover = Effect.gen(function* allowsServerWithPlover() {
  const found = yield* rulesAndFiles({
    "libs/app/package.json": `{ "name": "app", "dependencies": { "@r_masseater/plover": "1.0.0" }, "exports": { ".": "./src/index.ts" } }`,
    "libs/app/vite.config.ts": ORACLE_CONFIG,
    "libs/app/src/index.ts": `export { api } from "./api.server.ts";\n`,
    "libs/app/src/api.server.ts": `export const api = 1;\n`,
  });

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.allowed-src-files.unopted */
const ignoresUnoptedWorkspaces = Effect.gen(function* ignoresUnoptedWorkspaces() {
  const found = yield* rulesAndFiles({
    "libs/plain/package.json": `{ "name": "plain" }`,
    "libs/plain/vite.config.ts": `export default {};\n`,
    "libs/plain/src/index.test.support.ts": `export const helper = 1;\n`,
  });

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.allowed-src-files.provenance */
const requiresProvenanceForFixtures = Effect.gen(function* requiresProvenanceForFixtures() {
  const found = yield* rulesAndFiles({
    "libs/kit/package.json": `{ "name": "kit", "exports": { ".": "./src/index.ts" } }`,
    "libs/kit/vite.config.ts": ORACLE_CONFIG,
    "libs/kit/src/index.ts": `export const value = 1;\n`,
    "libs/kit/src/fixtures/helper.test.support.ts": `export const bad = 1;\n`,
    "libs/kit/src/fixtures/upstream/LICENSE": `MIT\n`,
    "libs/kit/src/fixtures/upstream/case.client.ts": `export const ok = 1;\n`,
  });

  expect(found).toStrictEqual(["allowed-src-files:libs/kit/src/fixtures/helper.test.support.ts"]);
});

layer(fixtureLayer)("allowed-src-files", (it) => {
  it.effect(
    "allows production, oracle test, boundary test, and .d.ts files, and rejects helpers",
    () => allowsThreeKindsAndRejectsHelpers,
  );

  it.effect(
    "allows .server.ts files only when the workspace depends on plover",
    () => allowsServerWithPlover,
  );

  it.effect("ignores workspaces that do not opt into msch.oracles", () => ignoresUnoptedWorkspaces);

  it.effect(
    "rejects un-provenanced fixtures directories while allowing LICENSE-backed upstream corpora",
    () => requiresProvenanceForFixtures,
  );
});
