import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkPublicEntries } from "./public-entries.ts";

/** @hime5 msch.test.public-entries.workspace */
const WORKSPACE = "packages:\n  - apps/*\n  - libs/*\n";

/** @hime5 msch.test.public-entries.module */
const MODULE = "export const value = 1;\n";

const locationsIn = Effect.fn("locationsIn")(function* locationsIn(
  contents: Readonly<Record<string, string>>,
) {
  const root = yield* gitRepositoryWith({ "pnpm-workspace.yaml": WORKSPACE, ...contents });
  const files = yield* RepositoryFiles;
  const problems = yield* checkPublicEntries(root);
  const locations = pipe(
    problems,
    Arr.map(({ file, rule }) => `${rule} ${files.relative(root, file)}`),
  );
  return Arr.sort(locations, Str.Order);
});

/** @hime5 msch.test.public-entries.accepts-module-entries */
const acceptsModuleEntries = Effect.gen(function* acceptsModuleEntries() {
  const found = yield* locationsIn({
    "libs/kit/package.json": `{ "name": "kit", "exports": { ".": "./src/index.ts", "./run": "./src/run/index.ts" }, "bin": { "kit": "./bin/kit.ts" } }`,
    "libs/kit/bin/kit.ts": MODULE,
    "libs/kit/src/index.ts": MODULE,
    "libs/kit/src/run/index.ts": MODULE,
    "apps/web/package.json": `{ "name": "web", "exports": { ".": "./src/server.ts", "./run": "./src/run-web/index.ts" }, "bin": { "seed": "./bin/seed.ts" } }`,
    "apps/web/bin/seed.ts": MODULE,
    "apps/web/src/server.ts": MODULE,
    "apps/web/src/run-web/index.ts": MODULE,
  });

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.public-entries.reports-entries-inside-modules */
const reportsEntriesInsideModules = Effect.gen(function* reportsEntriesInsideModules() {
  const found = yield* locationsIn({
    "libs/kit/package.json": `{ "name": "kit", "exports": { ".": "./src/run/model/run.ts" } }`,
    "libs/kit/src/run/model/run.ts": MODULE,
    "apps/web/package.json": `{ "name": "web", "exports": { ".": "./src/run-web/run.ts" } }`,
    "apps/web/src/run-web/run.ts": MODULE,
  });

  expect(found).toStrictEqual([
    "public-entry apps/web/src/run-web/run.ts",
    "public-entry libs/kit/src/run/model/run.ts",
  ]);
});

layer(fixtureLayer)("public entries", (it) => {
  it.effect("accepts module entries, bin/ included", () => acceptsModuleEntries);

  it.effect(
    "reports a package entry that points inside a module",
    () => reportsEntriesInsideModules,
  );
});
