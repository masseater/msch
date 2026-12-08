import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkNestedDocs } from "./nested-docs.ts";

/**
 * pnpm workspace file declaring the apps, libs and tools directories of the fixtures.
 * @hime5 msch.test.nested-docs.workspaces
 */
const WORKSPACES = "packages:\n  - apps/*\n  - libs/*\n  - tools/*\n";

/**
 * Minimal Vite config that marks a directory as a site without a package.json.
 * @hime5 msch.test.nested-docs.site-config
 */
const SITE_CONFIG = "export default {};\n";

/**
 * Manifest of a published workspace.
 * @hime5 msch.test.nested-docs.public-package
 */
const PUBLIC_PACKAGE = '{ "name": "published" }';

/**
 * Manifest of an unpublished workspace.
 * @hime5 msch.test.nested-docs.private-package
 */
const PRIVATE_PACKAGE = '{ "name": "site", "private": true }';

/** Runs the nested docs check on a fixture repository and lists the findings by file and rule. */
const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({ "pnpm-workspace.yaml": WORKSPACES, ...files });
  const problems = yield* checkNestedDocs(root);
  return pipe(
    sortProblems(problems),
    Arr.map((problem) => `${repositoryFiles.relative(root, problem.file)} ${problem.rule}`),
  );
});

/**
 * Agent docs below the root and README files outside a workspace directory are reported.
 * @hime5 msch.test.nested-docs.flags-nested-docs
 */
const flagsNestedDocs = Effect.gen(function* flagsNestedDocs() {
  const findings = yield* findingsFor({
    "apps/site/AGENTS.md": "# site\n",
    "apps/site/CLAUDE.md": "@AGENTS.md\n",
    "apps/site/vite.config.ts": SITE_CONFIG,
    "apps/site/README.md": "# site\n",
    "apps/other/package.json": PRIVATE_PACKAGE,
    "apps/other/docs/README.md": "# docs\n",
    "libs/published/AGENTS.md": "# published\n",
    "tools/script/readme.txt": "notes\n",
    "docs/guide/Readme.md": "# guide\n",
  });

  expect(findings).toStrictEqual([
    "apps/other/docs/README.md nested-docs",
    "apps/other/package.json workspace-agents-md",
    "apps/site/AGENTS.md nested-docs",
    "apps/site/CLAUDE.md nested-docs",
    "apps/site/README.md nested-docs",
    "docs/guide/Readme.md nested-docs",
    "libs/published/AGENTS.md nested-docs",
    "tools/script/readme.txt nested-docs",
  ]);
});

/**
 * Root documents and a README beside a workspace's package.json get no findings.
 * @hime5 msch.test.nested-docs.passes-root-docs-and-workspace-readmes
 */
const passesRootDocsAndWorkspaceReadmes = Effect.gen(function* passesRootDocsAndWorkspaceReadmes() {
  const findings = yield* findingsFor({
    "AGENTS.md": "# repo\n",
    "CLAUDE.md": "@AGENTS.md\n",
    "README.md": "# repo\n",
    "libs/published/package.json": PUBLIC_PACKAGE,
    "libs/published/AGENTS.md": "# published\n",
    "libs/published/README.md": "# published\n",
    "apps/site/package.json": PRIVATE_PACKAGE,
    "apps/site/AGENTS.md": "# site\n",
    "apps/site/README.md": "# site\n",
    "apps/site/public/avatars/claude.svg": "<svg/>",
    "docs/agents.md.example": "example\n",
  });

  expect(findings).toStrictEqual([]);
});

/**
 * An AGENTS.md directly in a workspace passes while deeper ones, overrides and CLAUDE.md copies are
 * reported.
 * @hime5 msch.test.nested-docs.allows-workspace-agents-md
 */
const allowsWorkspaceAgentsMd = Effect.gen(function* allowsWorkspaceAgentsMd() {
  const findings = yield* findingsFor({
    "AGENTS.md": "# repo\n",
    "apps/site/package.json": PRIVATE_PACKAGE,
    "apps/site/AGENTS.md": "# site\n",
    "apps/site/CLAUDE.md": "@AGENTS.md\n",
    "apps/site/src/AGENTS.md": "# src\n",
    "apps/site/AGENTS.override.md": "# override\n",
    "docs/AGENTS.md": "# docs\n",
  });

  expect(findings).toStrictEqual([
    "apps/site/AGENTS.override.md nested-docs",
    "apps/site/CLAUDE.md nested-docs",
    "apps/site/src/AGENTS.md nested-docs",
    "docs/AGENTS.md nested-docs",
  ]);
});

/**
 * A workspace without its own AGENTS.md is reported at its package.json.
 * @hime5 msch.test.nested-docs.flags-workspaces-without-agents-md
 */
const flagsWorkspacesWithoutAgentsMd = Effect.gen(function* flagsWorkspacesWithoutAgentsMd() {
  const findings = yield* findingsFor({
    "AGENTS.md": "# repo\n",
    "apps/site/package.json": PRIVATE_PACKAGE,
    "apps/site/AGENTS.md": "# site\n",
    "apps/other/package.json": PRIVATE_PACKAGE,
    "libs/published/package.json": PUBLIC_PACKAGE,
    "libs/published/README.md": "# published\n",
  });

  expect(findings).toStrictEqual([
    "apps/other/package.json workspace-agents-md",
    "libs/published/package.json workspace-agents-md",
  ]);
});

layer(fixtureLayer)("nested docs", (it) => {
  it.effect(
    "flags AGENTS.md and CLAUDE.md below the root, and README files outside a workspace directory",
    () => flagsNestedDocs,
  );

  it.effect(
    "passes the root documents and a README next to a workspace's package.json",
    () => passesRootDocsAndWorkspaceReadmes,
  );

  it.effect("passes AGENTS.md directly in a workspace", () => allowsWorkspaceAgentsMd);

  it.effect("flags a workspace without its own AGENTS.md", () => flagsWorkspacesWithoutAgentsMd);
});
