import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkPublishedReadme } from "./published-readme.ts";

/**
 * Runs the published README check on a fixture repository and lists its findings as file, line and
 * column.
 */
const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const problems = yield* checkPublishedReadme(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)}:${String(problem.column)}`,
    ),
  );
});

/**
 * Checks that Japanese in a published workspace README is flagged, while private workspaces and the
 * private root are not.
 * @hime5 msch.test.published-readme.flags-japanese-in-published
 */
const flagsJapaneseInPublishedReadmes = Effect.gen(function* flagsJapaneseInPublishedReadmes() {
  const findings = yield* findingsFor({
    "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
    "package.json": '{ "name": "repo", "private": true }',
    "README.md": "# repo\n\nリポジトリ\n",
    "libs/kit/package.json": '{ "name": "kit" }',
    "libs/kit/README.md": "# kit\n\nRun `kit` で検査する。\n",
    "libs/english/package.json": '{ "name": "english" }',
    "libs/english/README.md": "# english\n\nRun `english`.\n",
    "libs/internal/package.json": '{ "name": "internal", "private": true }',
    "libs/internal/README.md": "# internal\n\n内部用\n",
  });

  expect(findings).toStrictEqual(["libs/kit/README.md:3:11"]);
});

/**
 * Checks that a published root package's README must be in English too.
 * @hime5 msch.test.published-readme.flags-published-root
 */
const flagsPublishedRootPackage = Effect.gen(function* flagsPublishedRootPackage() {
  const findings = yield* findingsFor({
    "package.json": '{ "name": "single" }',
    "README.md": "# single\n\n日本語\n",
  });

  expect(findings).toStrictEqual(["README.md:3:1"]);
});

/**
 * Checks that a published workspace without a README is flagged.
 * @hime5 msch.test.published-readme.flags-missing-readme
 */
const flagsMissingReadme = Effect.gen(function* flagsMissingReadme() {
  const findings = yield* findingsFor({
    "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
    "package.json": '{ "name": "repo", "private": true }',
    "README.md": "# repo\n",
    "libs/bare/package.json": '{ "name": "bare" }',
    "libs/internal/package.json": '{ "name": "internal", "private": true }',
  });

  expect(findings).toStrictEqual(["libs/bare/README.md:1:1"]);
});

layer(Layer.mergeAll(nodeServicesLayer, fixtureLayer))("checkPublishedReadme", (it) => {
  it.effect(
    "flags Japanese in the README of a published workspace",
    () => flagsJapaneseInPublishedReadmes,
  );

  it.effect(
    "flags Japanese in the README of a published root package",
    () => flagsPublishedRootPackage,
  );

  it.effect("flags a published workspace without a README", () => flagsMissingReadme);
});
