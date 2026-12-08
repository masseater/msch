import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkPublishedManifests } from "./published-manifests.ts";

/**
 * Case where a published package depends on a private workspace, which cannot be installed from
 * npm.
 * @hime5 msch.private-dependency.test.flags-private
 */
const flagsPrivateWorkspaceDependencies = Effect.gen(function* flagsPrivateWorkspaceDependencies() {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    "package.json": '{ "name": "root", "private": true }\n',
    "libs/host/package.json": '{ "name": "@local/host", "private": true }\n',
    "libs/shared/package.json": '{ "name": "@r_masseater/shared", "publishConfig": {} }\n',
    "libs/cli/package.json": `{
  "name": "@r_masseater/cli",
  "publishConfig": {},
  "dependencies": {
    "@local/host": "workspace:*",
    "@r_masseater/shared": "workspace:*"
  },
  "devDependencies": { "root": "workspace:*" }
}
`,
    "libs/bundled/package.json": `{
  "name": "@r_masseater/bundled",
  "publishConfig": {},
  "devDependencies": { "@local/host": "workspace:*" }
}
`,
  });
  const problems = yield* checkPublishedManifests(root);

  expect(
    pipe(
      sortProblems(problems),
      Arr.filter((problem) => problem.rule === "private-workspace-dependency"),
      Arr.map(
        (problem) =>
          `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.message}`,
      ),
    ),
  ).toStrictEqual([
    'libs/cli/package.json:5 lists the private workspace package "@local/host" in dependencies. A private package is never on npm, so pnpm refuses to pack this package and an install could not resolve it. Move "@local/host" to devDependencies so that vp pack bundles it.',
  ]);
});

layer(fixtureLayer)("published packages depend only on published packages", (it) => {
  it.effect(
    "flags a private workspace package in dependencies",
    () => flagsPrivateWorkspaceDependencies,
  );
});
