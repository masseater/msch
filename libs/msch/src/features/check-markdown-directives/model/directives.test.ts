import { layer } from "@effect/vitest";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { sortProblems } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import { fixtureLayer, gitRepositoryWith } from "#/shared/lib/repository.test.support.ts";

import { checkMarkdownDirectives } from "./directives.ts";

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

const flagsDisableCommentsWithoutRuleNames = Effect.gen(
  function* flagsDisableCommentsWithoutRuleNames() {
    const findings = yield* findingsFor({
      "a.md": "# A\n\n<!-- y8-disable -->\ntext\n<!-- y8-enable -->\n",
      "b.md": "# B\n\nsentence <!-- textlint-disable --> text <!-- textlint-enable -->\n",
      "c.md": "# C\n\n<!-- markdownlint-disable-next-line -->\ntext\n",
      "d.md": "# D\n\n<!-- y8-disable-file  -- only a reason -->\ntext\n",
    });
    expect(findings).toStrictEqual([
      "a.md:3:1 markdown-directive",
      "b.md:3:10 markdown-directive",
      "c.md:3:1 markdown-directive",
      "d.md:3:1 markdown-directive",
    ]);
  },
);

const passesNamedAndQuotedComments = Effect.gen(function* passesNamedAndQuotedComments() {
  const findings = yield* findingsFor({
    "a.md": "# A\n\n<!-- y8-disable MD033 MD041 -->\ntext\n<!-- y8-enable MD033 MD041 -->\n",
    "b.md":
      "# B\n\nsentence <!-- textlint-disable no-taigendome -- why -->text<!-- textlint-enable no-taigendome -->\n",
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
  it.effect("flags disable comments that name no rule", () => flagsDisableCommentsWithoutRuleNames);
  it.effect(
    "passes named comments, quoted examples, fixtures and other file types",
    () => passesNamedAndQuotedComments,
  );
});
