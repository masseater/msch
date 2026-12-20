import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkPublishedManifests } from "./published-manifests.ts";

const directoryFindings = Effect.fn(function* directoryFindings(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const problems = yield* checkPublishedManifests(root);
  return pipe(
    sortProblems(problems),
    Arr.filter((problem) => problem.rule === "package-directory"),
    Arr.map((problem) => repositoryFiles.relative(root, problem.file)),
  );
});

/** @hime5 msch.test.package-directory.flags-published-packages-in-another-directory */
const flagsPublishedPackagesInAnotherDirectory = Effect.gen(
  function* flagsPublishedPackagesInAnotherDirectory() {
    const findings = yield* directoryFindings({
      "package.json": '{ "name": "root", "publishConfig": {} }\n',
      "libs/kit/package.json": '{ "name": "@example-org/kit", "publishConfig": {} }\n',
      "libs/old-kit/package.json": '{ "name": "@example-org/new-kit", "publishConfig": {} }\n',
      "libs/bare/package.json": '{ "name": "bare-tool", "publishConfig": {} }\n',
      "apps/web/package.json": '{ "name": "site", "private": true, "publishConfig": {} }\n',
      "tools/cli/package.json": '{ "name": "command" }\n',
    });

    expect(findings).toStrictEqual(["libs/bare/package.json", "libs/old-kit/package.json"]);
  },
);

layer(fixtureLayer)("published packages are named after their directories", (it) => {
  it.effect(
    "flags a published package whose name differs from its directory, judged by its publish settings",
    () => flagsPublishedPackagesInAnotherDirectory,
  );
});
