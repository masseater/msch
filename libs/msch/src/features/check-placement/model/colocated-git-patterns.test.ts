import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkColocatedGitPatterns } from "./colocated-git-patterns.ts";

/**
 * Runs the colocation check over a fixture repository and returns each problem as a sorted
 * "file:line message" string.
 */
const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const problems = yield* checkColocatedGitPatterns(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${problem.line} ${problem.message}`,
    ),
  );
});

/**
 * Fixture repository with apps, libs and a .claude workspace, which the pattern files of each case
 * are added to.
 * @hime5 msch.test.colocated-git-patterns.workspaces
 */
const WORKSPACES = {
  "package.json": '{ "name": "repo" }',
  "pnpm-workspace.yaml": "packages:\n  - apps/*\n  - libs/*\n  - .claude\n",
  "apps/site/package.json": '{ "name": "site" }',
  "apps/desk/package.json": '{ "name": "desk" }',
  "libs/kit/package.json": '{ "name": "kit" }',
  ".claude/package.json": '{ "name": "hooks" }',
} as const;

/**
 * Checks that root .gitignore entries matching paths of a single workspace, or of several
 * workspaces at one level, are reported with where to move them.
 * @hime5 msch.test.colocated-git-patterns.flags-entries-inside-a-workspace
 */
const flagsEntriesInsideAWorkspace = Effect.gen(function* flagsEntriesInsideAWorkspace() {
  const findings = yield* findingsFor({
    ...WORKSPACES,
    ".gitignore": Arr.join("\n")([
      "# build",
      "node_modules",
      "/target/",
      "libs/kit/cache/",
      "!/libs/kit/cache/keep",
      ".claude/worktrees/",
      "/apps/*/gen/",
      "**/snapshots/*.new.png",
      ".agents/skills/*",
      "",
    ]),
  });

  expect(findings).toStrictEqual([
    ".gitignore:4 matches only paths inside the workspace libs/kit. Move it to libs/kit/.gitignore and write it relative to that directory.",
    ".gitignore:5 matches only paths inside the workspace libs/kit. Move it to libs/kit/.gitignore and write it relative to that directory.",
    ".gitignore:6 matches only paths inside the workspace .claude. Move it to .claude/.gitignore and write it relative to that directory.",
    ".gitignore:7 matches paths inside the workspaces apps/desk, apps/site. Move it to the .gitignore of each workspace that needs it, or start it with **/ when it belongs to a tool any workspace can use.",
  ]);
});

/**
 * Checks that a workspace .gitignore entry already applied by the root .gitignore is reported for
 * deletion.
 * @hime5 msch.test.colocated-git-patterns.flags-repeated-entries
 */
const flagsRepeatedEntries = Effect.gen(function* flagsRepeatedEntries() {
  const findings = yield* findingsFor({
    ...WORKSPACES,
    ".gitignore": "node_modules\n.idea/\n.vscode/*\n.vitest\n",
    "apps/site/.gitignore": "node_modules/\n.idea\n.vscode/*\n/dist/\n!node_modules\n",
    "apps/desk/.gitignore": ".idea/\n/.vitest/\nlibs/.vitest\n",
  });

  expect(findings).toStrictEqual([
    "apps/desk/.gitignore:1 repeats .idea/ from the root .gitignore, which already applies here. Delete it.",
    "apps/desk/.gitignore:2 repeats .vitest from the root .gitignore, which already applies here. Delete it.",
    "apps/site/.gitignore:1 repeats node_modules from the root .gitignore, which already applies here. Delete it.",
  ]);
});

/**
 * Checks that repository-wide entries at the root and workspace entries kept in their own workspace
 * raise nothing.
 * @hime5 msch.test.colocated-git-patterns.passes-colocated-entries
 */
const passesColocatedEntries = Effect.gen(function* passesColocatedEntries() {
  const findings = yield* findingsFor({
    ...WORKSPACES,
    ".gitignore": "node_modules\n/target/\n**/src-tauri/permissions/\n",
    "libs/kit/.gitignore": "/cache/\n*.traineddata\n",
    "apps/site/.gitignore": "/gen/\n",
  });

  expect(findings).toStrictEqual([]);
});

/**
 * Checks that .gitattributes entries are held to the same rules: one placed for a single workspace
 * and one repeated from the root are both reported.
 * @hime5 msch.test.colocated-git-patterns.flags-attributes
 */
const flagsAttributes = Effect.gen(function* flagsAttributes() {
  const findings = yield* findingsFor({
    ...WORKSPACES,
    ".gitattributes":
      "pnpm-lock.yaml linguist-generated\n**/generated/** linguist-generated\nlibs/kit/out.js   linguist-generated\n",
    "apps/site/.gitattributes":
      "**/generated/** linguist-generated\n**/generated/** -diff\n/data/** binary\n",
  });

  expect(findings).toStrictEqual([
    ".gitattributes:3 matches only paths inside the workspace libs/kit. Move it to libs/kit/.gitattributes and write it relative to that directory.",
    "apps/site/.gitattributes:1 repeats **/generated/** from the root .gitattributes, which already applies here. Delete it.",
  ]);
});

layer(fixtureLayer)("colocated ignores", (it) => {
  it.effect(
    "flags a .gitignore entry that matches only paths inside a workspace below it",
    () => flagsEntriesInsideAWorkspace,
  );

  it.effect(
    "flags a workspace entry that repeats one from an enclosing .gitignore",
    () => flagsRepeatedEntries,
  );

  it.effect(
    "flags a .gitattributes entry inside a workspace and one an enclosing .gitattributes already sets",
    () => flagsAttributes,
  );

  it.effect(
    "passes repository-wide entries at the root and workspace entries in the workspace",
    () => passesColocatedEntries,
  );
});
