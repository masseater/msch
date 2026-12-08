import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkRootReadme } from "./root-readme.ts";

/**
 * pnpm workspace file declaring the apps, libs and plugins directories of the fixtures.
 * @hime5 msch.test.root-readme.pnpm-workspace
 */
const PNPM_WORKSPACE = "packages:\n  - apps/*\n  - libs/*\n  - plugins/*\n";

/** Runs the root README check on a fixture repository and lists findings with line and column. */
const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({ "pnpm-workspace.yaml": PNPM_WORKSPACE, ...files });
  const problems = yield* checkRootReadme(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${problem.line}:${problem.column} ${problem.rule}`,
    ),
  );
});

/**
 * Manifests of the root and three workspaces whose names the root docs must not mention.
 * @hime5 msch.test.root-readme.workspaces
 */
const WORKSPACES = {
  "package.json": '{ "name": "repo" }',
  "apps/site/package.json": '{ "name": "@repo/site" }',
  "apps/site-demo/package.json": '{ "name": "@repo/site-demo" }',
  "libs/kit/package.json": '{ "name": "toolkit" }',
} as const;

/**
 * A workspace's directory, basename or package name in the root README is reported at each mention.
 * @hime5 msch.test.root-readme.flags-workspace-names
 */
const flagsWorkspaceNames = Effect.gen(function* flagsWorkspaceNames() {
  const findings = yield* findingsFor({
    ...WORKSPACES,
    "README.md": Arr.join("\n")([
      "# repo",
      "",
      "| site | https://example.com/site/ |",
      "See `apps/site-demo` and toolkit.",
      "Install @repo/site.",
    ]),
  });

  expect(findings).toStrictEqual([
    "README.md:3:3 root-readme",
    "README.md:3:30 root-readme",
    "README.md:4:6 root-readme",
    "README.md:4:26 root-readme",
    "README.md:5:9 root-readme",
  ]);
});

/**
 * A workspace named in the root AGENTS.md is reported while a workspace AGENTS.md may name it.
 * @hime5 msch.test.root-readme.flags-workspace-names-in-root-agent-docs
 */
const flagsWorkspaceNamesInRootAgentDocs = Effect.gen(
  function* flagsWorkspaceNamesInRootAgentDocs() {
    const findings = yield* findingsFor({
      ...WORKSPACES,
      "AGENTS.md": "Run the check in toolkit.\n",
      "CLAUDE.md": "@AGENTS.md\n",
      "apps/site/AGENTS.md": "The site workspace keeps its own rules.\n",
    });

    expect(findings).toStrictEqual(["AGENTS.md:1:18 root-readme"]);
  },
);

/**
 * A root README about the whole repository and a workspace's own README get no findings.
 * @hime5 msch.test.root-readme.passes-repository-wide-readme
 */
const passesRepositoryWideReadme = Effect.gen(function* passesRepositoryWideReadme() {
  const findings = yield* findingsFor({
    ...WORKSPACES,
    "README.md":
      "# repo\n\nA website and the things it hosts. The list is on websites and kits pages.\n",
    "apps/site/README.md": "# site\n\nThe site workspace.\n",
  });

  expect(findings).toStrictEqual([]);
});

/**
 * Root docs naming msch as the home of every check get no findings.
 * @hime5 msch.test.root-readme.passes-the-check-policy
 */
const passesTheCheckPolicy = Effect.gen(function* passesTheCheckPolicy() {
  const findings = yield* findingsFor({
    ...WORKSPACES,
    "libs/msch/package.json": '{ "name": "@r_masseater/msch" }',
    "README.md": "# repo\n\nEvery check lives in [msch](libs/msch).\n",
    "AGENTS.md": "Put every check into msch.\n",
  });

  expect(findings).toStrictEqual([]);
});

/**
 * Marketplace plugin names are allowed in the root README, but paths inside them and app package
 * names are reported.
 * @hime5 msch.test.root-readme.names-marketplace-plugins-but-not-their-paths
 */
const namesMarketplacePluginsButNotTheirPaths = Effect.gen(
  function* namesMarketplacePluginsButNotTheirPaths() {
    const findings = yield* findingsFor({
      "package.json": '{ "name": "repo" }',
      "plugins/teacher/package.json": '{ "name": "teacher" }',
      "apps/harbor/package.json": '{ "name": "@repo/harbor" }',
      "plugins/harbor/package.json": '{ "name": "plugin-harbor" }',
      ".claude-plugin/marketplace.json":
        '{ "plugins": [{ "name": "teacher", "source": "./plugins/teacher" }, { "name": "harbor", "source": "./plugins/harbor" }] }',
      "README.md": Arr.join("\n")([
        "# repo",
        "",
        "Install teacher or harbor with claude plugin install teacher@repo.",
        "Its license is in plugins/teacher/LICENSE.",
        "The dashboard is @repo/harbor.",
      ]),
    });

    expect(findings).toStrictEqual(["README.md:4:19 root-readme", "README.md:5:18 root-readme"]);
  },
);

layer(fixtureLayer)("root readme", (it) => {
  it.effect(
    "lets the root README name a marketplace plugin, even one sharing an app's name, but not a path inside it",
    () => namesMarketplacePluginsButNotTheirPaths,
  );

  it.effect(
    "flags a workspace's directory, basename or package name in the root README",
    () => flagsWorkspaceNames,
  );

  it.effect(
    "flags a workspace named in the root AGENTS.md but not in a workspace AGENTS.md",
    () => flagsWorkspaceNamesInRootAgentDocs,
  );

  it.effect(
    "passes a root README about the whole repository and a workspace's own README",
    () => passesRepositoryWideReadme,
  );

  it.effect("passes the check policy msch named in the root docs", () => passesTheCheckPolicy);
});
