import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkPublishedManifests } from "./published-manifests.ts";

/**
 * Runs the published-manifest checks over a fixture repository and keeps only the package-scope
 * findings as "file:line rule" strings.
 */
const scopeFindings = Effect.fn("scopeFindings")(function* scopeFindings(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const problems = yield* checkPublishedManifests(root);
  return pipe(
    sortProblems(problems),
    Arr.filter((problem) => problem.rule === "package-scope"),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
    ),
  );
});

/**
 * Checks that published packages without the scope most published packages share, or with another
 * scope, are reported while private ones are skipped.
 * @hime5 msch.test.package-scope.flags-published-packages-outside-the-scope
 */
const flagsPublishedPackagesOutsideTheScope = Effect.gen(
  function* flagsPublishedPackagesOutsideTheScope() {
    const findings = yield* scopeFindings({
      "package.json": '{ "name": "root", "private": true }\n',
      "apps/web/package.json": '{ "name": "web" }\n',
      "libs/scoped/package.json":
        '{ "name": "@example-org/scoped", "publishConfig": { "access": "public" } }\n',
      "libs/second/package.json": '{ "name": "@example-org/second", "publishConfig": {} }\n',
      "libs/bare/package.json":
        '{\n  "publishConfig": { "access": "public" },\n  "name": "bare"\n}\n',
      "libs/other/package.json": '{ "name": "@other/tool", "publishConfig": {} }\n',
      "libs/kept/package.json": '{ "name": "kept", "private": true, "publishConfig": {} }\n',
    });

    expect(findings).toStrictEqual([
      "libs/bare/package.json:3 package-scope",
      "libs/other/package.json:1 package-scope",
    ]);
  },
);

/**
 * Checks that no finding is raised when no published package has an npm scope to compare against.
 * @hime5 msch.test.package-scope.checks-nothing-without-a-scope
 */
const checksNothingWithoutAScope = Effect.gen(function* checksNothingWithoutAScope() {
  const findings = yield* scopeFindings({
    "package.json": '{ "name": "root", "private": true }\n',
    "libs/bare/package.json": '{ "name": "bare", "publishConfig": {} }\n',
  });

  expect(findings).toStrictEqual([]);
});

layer(fixtureLayer)("published packages share one scope", (it) => {
  it.effect(
    "flags a published package outside the scope most of them use",
    () => flagsPublishedPackagesOutsideTheScope,
  );

  it.effect(
    "checks nothing when no published package has a scope",
    () => checksNothingWithoutAScope,
  );
});
