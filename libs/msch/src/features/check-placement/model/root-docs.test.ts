import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkRootDocs } from "./root-docs.ts";

/**
 * Case where markdown at the repository root other than the expected documents is reported, while
 * nested docs are left alone.
 * @hime5 msch.test.root-docs.flags-stray-root-docs
 */
const flagsStrayRootDocs = Effect.gen(function* flagsStrayRootDocs() {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    "README.md": "# repo\n",
    "README.ja.md": "# repo\n",
    "AGENTS.md": "- rule\n",
    "CLAUDE.md": "@AGENTS.md\n",
    "ARCHITECTURE.md": "# map\n",
    "DESIGN.md": "# design\n",
    "CHANGELOG.md": "# changelog\n",
    "LICENSE.md": "MIT\n",
    "SPEC.md": "# spec\n",
    "TODO.md": "- task\n",
    "notes.mdx": "# notes\n",
    "docs/plan.md": "# plan\n",
    "apps/site/NOTES.md": "# notes\n",
    "package.json": '{ "name": "repo" }',
  });
  const problems = yield* checkRootDocs(root);

  expect(
    pipe(
      sortProblems(problems),
      Arr.map((problem) => `${repositoryFiles.relative(root, problem.file)} ${problem.rule}`),
    ),
  ).toStrictEqual(["SPEC.md root-docs", "TODO.md root-docs", "notes.mdx root-docs"]);
});

layer(fixtureLayer)("root docs", (it) => {
  it.effect(
    "flags markdown at the root other than the documents that belong there",
    () => flagsStrayRootDocs,
  );
});
