import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkMarkdownDirectives } from "./directives.ts";

/**
 * Runs the markdown directive check on a fixture repository and lists each finding as file, line,
 * column and rule.
 */
const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const problems = yield* checkMarkdownDirectives(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)}:${String(problem.column)} ${problem.rule}`,
    ),
  );
});

/**
 * Checks that every y8, textlint and markdownlint comment that turns a check off is reported, with
 * or without rules or a reason.
 * @hime5 msch.test.directives.flags-every-disable-comment
 */
const flagsEveryDisableComment = Effect.gen(function* flagsEveryDisableComment() {
  const findings = yield* findingsFor({
    "a.md": "# A\n\n<!-- y8-disable -->\ntext\n<!-- y8-enable -->\n",
    "b.md": "# B\n\nsentence <!-- textlint-disable --> text <!-- textlint-enable -->\n",
    "c.md": "# C\n\n<!-- markdownlint-disable-next-line -->\ntext\n",
    "d.md": "# D\n\n<!-- y8-disable-file  -- only a reason -->\ntext\n",
    "e.md": "# E\n\n<!-- y8-disable MD033 MD041 -->\ntext\n<!-- y8-enable MD033 MD041 -->\n",
    "f.md":
      "# F\n\nsentence <!-- textlint-disable no-taigendome -- why -->text<!-- textlint-enable no-taigendome -->\n",
  });

  expect(findings).toStrictEqual([
    "a.md:3:1 markdown-directive",
    "a.md:5:1 markdown-directive",
    "b.md:3:10 markdown-directive",
    "b.md:3:41 markdown-directive",
    "c.md:3:1 markdown-directive",
    "d.md:3:1 markdown-directive",
    "e.md:3:1 markdown-directive",
    "e.md:5:1 markdown-directive",
    "f.md:3:10 markdown-directive",
    "f.md:3:60 markdown-directive",
  ]);
});

/**
 * Checks that directives inside code spans and fences, look-alike comments, fixtures, changelogs
 * and non-Markdown files are left alone.
 * @hime5 msch.test.directives.passes-quoted-comments
 */
const passesQuotedComments = Effect.gen(function* passesQuotedComments() {
  const findings = yield* findingsFor({
    "c.md":
      "# C\n\nWrite `<!-- y8-disable -->` to stop every rule.\n\n```md\n<!-- y8-disable -->\n```\n",
    "d.md": "# D\n\n<!-- y8-disabled-by-hand -->\n",
    "fixtures/e.md": "<!-- markdownlint-disable -->\n",
    "CHANGELOG.md": "<!-- y8-disable -->\n",
    "src/note.txt": "<!-- y8-disable -->\n",
  });

  expect(findings).toStrictEqual([]);
});

layer(fixtureLayer)("markdown directives", (it) => {
  it.effect("flags every comment that turns a check off", () => flagsEveryDisableComment);

  it.effect("passes quoted examples, fixtures and other file types", () => passesQuotedComments);
});
