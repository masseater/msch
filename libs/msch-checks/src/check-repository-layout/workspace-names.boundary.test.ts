import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkWorkspaceNames } from "./workspace-names.ts";

const findingsIn = Effect.fn(function* findingsIn(contents: Readonly<Record<string, string>>) {
  const root = yield* gitRepositoryWith({
    "package.json": '{ "name": "example-core", "private": true }\n',
    "pnpm-workspace.yaml": "packages: [libs/*]\n",
    ...contents,
  });
  const files = yield* RepositoryFiles;
  const problems = yield* checkWorkspaceNames(root);
  const found = pipe(
    problems,
    Arr.map(({ file, rule }) => `${rule} ${files.relative(root, file)}`),
  );
  return Arr.sort(found, Str.Order);
});

/** @hime5 msch.test.workspace-names.reports-core */
const reportsCore = Effect.gen(function* reportsCore() {
  const found = yield* findingsIn({
    "libs/a-core/package.json": '{ "name": "@example/a-core" }\n',
    "libs/b-core/package.json": '{ "name": "@example/b" }\n',
    "libs/c/package.json": '{ "name": "c-core" }\n',
    "libs/core/package.json": '{ "name": "@example/core" }\n',
    "libs/d-core/package.json": '{ "private": true }\n',
  });

  expect(found).toStrictEqual([
    "workspace-name libs/a-core/package.json",
    "workspace-name libs/b-core/package.json",
    "workspace-name libs/c/package.json",
    "workspace-name libs/core/package.json",
    "workspace-name libs/d-core/package.json",
  ]);
});

/** @hime5 msch.test.workspace-names.passes-other-names */
const passesOtherNames = Effect.gen(function* passesOtherNames() {
  const found = yield* findingsIn({
    "libs/score/package.json": '{ "name": "@example/score" }\n',
    "libs/core-js/package.json": '{ "name": "@example/core-js" }\n',
    "libs/encore/package.json": '{ "name": "encore" }\n',
  });

  expect(found).toStrictEqual([]);
});

layer(fixtureLayer)("checkWorkspaceNames", (it) => {
  it.effect("reports each workspace whose package or directory is called core", () => reportsCore);

  it.effect("passes names that only hold the letters of core", () => passesOtherNames);
});
