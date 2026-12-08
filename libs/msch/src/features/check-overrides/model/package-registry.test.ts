import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkPackageRegistry } from "./package-registry.ts";

/**
 * Runs the registry check on a fixture repository and lists its findings as file, line and rule.
 */
const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const problems = yield* checkPackageRegistry(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
    ),
  );
});

/**
 * Checks that a pnpm workspace with no registry setting is flagged for not installing through
 * Takumi Guard.
 * @hime5 msch.test.package-registry.flags-workspace-without-guard
 */
const flagsAWorkspaceWithoutTheGuard = Effect.gen(function* flagsAWorkspaceWithoutTheGuard() {
  const findings = yield* findingsFor({
    "package.json": '{ "private": true }\n',
    "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
  });

  expect(findings).toStrictEqual(["pnpm-workspace.yaml:1 package-registry"]);
});

/**
 * Checks that registries other than the guard, in the workspace file or a workspace .npmrc, are
 * flagged while scoped ones are not.
 * @hime5 msch.test.package-registry.flags-another-registry
 */
const flagsAnotherRegistry = Effect.gen(function* flagsAnotherRegistry() {
  const findings = yield* findingsFor({
    "package.json": '{ "private": true }\n',
    "pnpm-workspace.yaml": "packages:\n  - libs/*\nregistry: https://registry.npmjs.org/\n",
    "libs/a/.npmrc": "@scope:registry=https://example.com/\nregistry=https://registry.npmjs.org/\n",
  });

  expect(findings).toStrictEqual([
    "libs/a/.npmrc:2 package-registry",
    "pnpm-workspace.yaml:3 package-registry",
  ]);
});

/**
 * Checks that a repository installing through Takumi Guard has no findings.
 * @hime5 msch.test.package-registry.passes-guard
 */
const passesTheGuard = Effect.gen(function* passesTheGuard() {
  const findings = yield* findingsFor({
    "package.json": '{ "private": true }\n',
    "pnpm-workspace.yaml": "packages:\n  - libs/*\nregistry: https://npm.flatt.tech\n",
    ".npmrc": "registry=https://npm.flatt.tech/\n",
  });

  expect(findings).toStrictEqual([]);
});

/**
 * Checks that a repository without a pnpm workspace is not checked.
 * @hime5 msch.test.package-registry.skips-without-workspace
 */
const skipsRepositoriesWithoutAWorkspace = Effect.gen(
  function* skipsRepositoriesWithoutAWorkspace() {
    const findings = yield* findingsFor({ "README.md": "# none\n" });

    expect(findings).toStrictEqual([]);
  },
);

layer(fixtureLayer)("installs go through Takumi Guard", (it) => {
  it.effect("flags a workspace without the guard", () => flagsAWorkspaceWithoutTheGuard);

  it.effect("flags another registry", () => flagsAnotherRegistry);

  it.effect("passes the guard", () => passesTheGuard);

  it.effect("skips repositories without a workspace", () => skipsRepositoriesWithoutAWorkspace);
});
