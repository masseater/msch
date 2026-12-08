import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkPublicEntries } from "./public-entries.ts";

/**
 * pnpm workspace manifest of the fixture repository, covering apps and libs.
 * @hime5 msch.test.public-entries.workspace
 */
const WORKSPACE = "packages:\n  - apps/*\n  - libs/*\n";

/**
 * Minimal module text used for every entry file of the fixtures.
 * @hime5 msch.test.public-entries.module
 */
const MODULE = "export const value = 1;\n";

/**
 * Builds a git repository with the given files and lists the sorted public-entry findings by rule
 * and path.
 */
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

/**
 * Checks that index entries, bin scripts and an app entry of a vertical-slice workspace are
 * accepted.
 * @hime5 msch.test.public-entries.accepts-entries-of-each-kind
 */
const acceptsEntriesOfEachKind = Effect.gen(function* acceptsEntriesOfEachKind() {
  const found = yield* locationsIn({
    "libs/kit/package.json": `{ "name": "kit", "exports": { ".": "./src/index.ts", "./run": "./src/run/index.ts" }, "bin": { "kit": "./bin/kit.ts" } }`,
    "libs/kit/bin/kit.ts": MODULE,
    "libs/kit/src/index.ts": MODULE,
    "libs/kit/src/run/index.ts": MODULE,
    "apps/web/package.json": `{ "name": "web", "exports": { ".": "./src/app/index.ts", "./run": "./src/features/run-web/index.ts" }, "bin": { "seed": "./bin/seed.ts" } }`,
    "apps/web/bin/seed.ts": MODULE,
    "apps/web/src/app/index.ts": MODULE,
    "apps/web/src/features/run-web/index.ts": MODULE,
    "libs/big/package.json": `{ "name": "big", "exports": { ".": "./src/app/index.ts" } }`,
    "libs/big/vite.config.ts": `export default { msch: { kind: "vertical-slice-architecture" } };\n`,
    "libs/big/src/app/index.ts": MODULE,
  });

  expect(found).toStrictEqual([]);
});

/**
 * Checks that a package entry pointing inside a slice or module segment is reported.
 * @hime5 msch.test.public-entries.reports-entries-inside-modules
 */
const reportsEntriesInsideModules = Effect.gen(function* reportsEntriesInsideModules() {
  const found = yield* locationsIn({
    "libs/kit/package.json": `{ "name": "kit", "exports": { ".": "./src/run/model/run.ts" } }`,
    "libs/kit/src/run/model/run.ts": MODULE,
    "apps/web/package.json": `{ "name": "web", "exports": { ".": "./src/features/run-web/run.ts" } }`,
    "apps/web/src/features/run-web/run.ts": MODULE,
  });

  expect(found).toStrictEqual([
    "public-entry apps/web/src/features/run-web/run.ts",
    "public-entry libs/kit/src/run/model/run.ts",
  ]);
});

layer(fixtureLayer)("public entries", (it) => {
  it.effect("accepts the entries each kind allows, bin/ included", () => acceptsEntriesOfEachKind);

  it.effect(
    "reports a package entry that points inside a slice or module",
    () => reportsEntriesInsideModules,
  );
});
