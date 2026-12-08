import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkCatalogEntries } from "./catalog-entries.ts";

/** Joins fixture lines into file text ending with a newline. */
const lines = (text: readonly string[]): string => pipe([...text, ""], Arr.join("\n"));

/**
 * Workspace manifest that sets minimumReleaseAgeExcludePrune off and leaves catalogPrune unset.
 * @hime5 msch.test.catalog-entries.prune-off-fixture
 */
const FIXTURE = {
  "pnpm-workspace.yaml": lines([
    "packages:",
    "  - libs/*",
    "catalog:",
    "  used: 1.0.0",
    "minimumReleaseAgeExcludePrune: false",
  ]),
};

/**
 * Checks that both catalog prune settings are reported when one is off and the other missing.
 * @hime5 msch.test.catalog-entries.flags-prune-settings-that-are-off
 */
const flagsPruneSettingsThatAreOff = Effect.gen(function* flagsPruneSettingsThatAreOff() {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(FIXTURE);
  const problems = yield* checkCatalogEntries(root);

  expect(
    pipe(
      sortProblems(problems),
      Arr.map(
        (problem) =>
          `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
      ),
    ),
  ).toStrictEqual([
    "pnpm-workspace.yaml:1 prune-setting-off",
    "pnpm-workspace.yaml:5 prune-setting-off",
  ]);
});

/**
 * Checks that a manifest with both prune settings on raises nothing.
 * @hime5 msch.test.catalog-entries.accepts-prune-settings-that-are-on
 */
const acceptsPruneSettingsThatAreOn = Effect.gen(function* acceptsPruneSettingsThatAreOn() {
  const root = yield* gitRepositoryWith({
    "pnpm-workspace.yaml": lines(["catalogPrune: true", "minimumReleaseAgeExcludePrune: true"]),
  });
  const problems = yield* checkCatalogEntries(root);

  expect(problems).toStrictEqual([]);
});

/**
 * Claude Code plugin workspaces, one private and one published to npm, used to show that only the
 * published one must use the catalog.
 * @hime5 msch.test.catalog-entries.plugins
 */
const PLUGINS: Readonly<Record<string, string>> = {
  "libs/plugin/package.json": lines([
    "{",
    '  "private": true,',
    '  "dependencies": { "kit": "0.1.0" }',
    "}",
  ]),
  "libs/plugin/.claude-plugin/plugin.json": "{}\n",
  "libs/npm-plugin/package.json": lines([
    "{",
    '  "name": "npm-plugin",',
    '  "dependencies": { "kit": "0.1.0" }',
    "}",
  ]),
  "libs/npm-plugin/.claude-plugin/plugin.json": "{}\n",
};

/**
 * Checks that dependency versions written in package.json instead of the catalog are reported,
 * while workspace, link, npm alias, peer and private plugin entries are not.
 * @hime5 msch.test.catalog-entries.flags-dependencies-written-outside-the-catalog
 */
const flagsDependenciesWrittenOutsideTheCatalog = Effect.gen(
  function* flagsDependenciesWrittenOutsideTheCatalog() {
    const repositoryFiles = yield* RepositoryFiles;
    const root = yield* gitRepositoryWith({
      "pnpm-workspace.yaml": lines([
        "packages:",
        "  - libs/*",
        "catalog:",
        "  listed: 1.0.0",
        "  other: 1.0.0",
        "catalogPrune: true",
        "minimumReleaseAgeExcludePrune: true",
      ]),
      "package.json": lines([
        "{",
        '  "devDependencies": { "listed": "catalog:", "bare": "2.0.0" }',
        "}",
      ]),
      "libs/a/package.json": lines([
        "{",
        '  "dependencies": { "other": "catalog:", "ranged": "^1.0.0", "sibling": "workspace:*" },',
        '  "devDependencies": { "local": "link:../x", "tool": "npm:real@1.0.0" },',
        '  "peerDependencies": { "peer": "^1.0.0" }',
        "}",
      ]),
      "docs/package.json": lines(["{", '  "dependencies": { "outside": "1.0.0" }', "}"]),
      ...PLUGINS,
    });
    const problems = yield* checkCatalogEntries(root);

    expect(
      pipe(
        sortProblems(problems),
        Arr.map(
          (problem) =>
            `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
        ),
      ),
    ).toStrictEqual([
      "libs/a/package.json:2 uncataloged-dependency",
      "libs/a/package.json:3 uncataloged-dependency",
      "libs/npm-plugin/package.json:3 uncataloged-dependency",
      "package.json:2 uncataloged-dependency",
    ]);
  },
);

layer(fixtureLayer)("catalog entries", (it) => {
  it.effect("flags prune settings that are off", () => flagsPruneSettingsThatAreOff);

  it.effect("accepts prune settings that are on", () => acceptsPruneSettingsThatAreOn);

  it.effect(
    "flags dependencies whose version is written in package.json instead of the catalog",
    () => flagsDependenciesWrittenOutsideTheCatalog,
  );
});
