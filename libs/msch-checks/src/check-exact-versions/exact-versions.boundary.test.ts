import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkExactVersions } from "./exact-versions.ts";

const lines = (text: readonly string[]): string => pipe([...text, ""], Arr.join("\n"));

/** @hime5 msch.test.exact-versions.fixture */
const FIXTURE = {
  "pnpm-workspace.yaml": lines([
    "catalog:",
    "  exact: 1.0.0",
    "  caret: ^1.0.0",
    "catalogs:",
    "  stack:",
    '    "@scope/tilde": ~2.0.0',
    "overrides:",
    "  kept: ^3.0.0",
  ]),
  "package.json": lines([
    "{",
    '  "private": true,',
    '  "dependencies": { "exact": "catalog:", "linked": "workspace:*" },',
    '  "devDependencies": { "floating": ">=1.0.0" },',
    '  "peerDependencies": { "peer": "^4.0.0" }',
    "}",
  ]),
  "libs/own/package.json": lines([
    "{",
    '  "name": "@own/own",',
    '  "dependencies": { "@own/caret": "workspace:^" },',
    '  "devDependencies": { "@own/floor": "workspace:>=0.1.0", "@own/guest": ">=0.1.0" },',
    '  "peerDependencies": {',
    '    "@own/host": "workspace:*",',
    '    "@own/guest": ">=0.1.0",',
    '    "@own/fixed": "0.3.0",',
    '    "@own/pinned": "workspace:0.2.0",',
    '    "@other/peer": "^1.0.0"',
    "  }",
    "}",
  ]),
};

/** @hime5 msch.test.exact-versions.flags-ranges */
const flagsRanges = Effect.gen(function* flagsRanges() {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(FIXTURE);
  const problems = yield* checkExactVersions(root);

  expect(
    pipe(
      sortProblems(problems),
      Arr.map(
        (problem) =>
          `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
      ),
    ),
  ).toStrictEqual([
    "libs/own/package.json:3 version-range",
    "libs/own/package.json:4 version-range",
    "libs/own/package.json:4 version-range",
    "libs/own/package.json:7 version-range",
    "package.json:4 version-range",
    "pnpm-workspace.yaml:3 version-range",
    "pnpm-workspace.yaml:6 version-range",
  ]);
});

layer(fixtureLayer)("exact versions", (test) => {
  test.effect(
    "flags ranges in manifests, catalogs and workspace specifiers, and in peers only for the own scope",
    () => flagsRanges,
  );
});
