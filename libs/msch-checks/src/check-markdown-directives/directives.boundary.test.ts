import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkMarkdownDirectives } from "./directives.ts";

const findingsFor = Effect.fn(function* findingsFor(files: Readonly<Record<string, string>>) {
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

/** @hime5 msch.test.directives.flags-every-disable-comment */
const flagsEveryDisableComment = Effect.gen(function* flagsEveryDisableComment() {
  const findings = yield* findingsFor({
    "a.md": "# A\n\n<!-- textlint-disable -->\ntext\n<!-- textlint-enable -->\n",
    "b.md": "# B\n\nsentence <!-- textlint-disable --> text <!-- textlint-enable -->\n",
    "c.md": "# C\n\n<!-- textlint-disable-next-line -->\ntext\n",
    "d.md": "# D\n\n<!-- textlint-disable-file  -- only a reason -->\ntext\n",
    "e.md": "# E\n\n<!-- textlint-disable prh ja -->\ntext\n<!-- textlint-enable prh ja -->\n",
    "f.md":
      "# F\n\nsentence <!-- textlint-disable no-taigendome -- why -->text<!-- textlint-enable no-taigendome -->\n",
    "g.md": "# G\n\n<!-- oxfmt-ignore -->\n| a |\n|--|\n\n<!-- prettier-ignore -->\n| a |\n|--|\n",
    "h.md":
      "# H\n\n<!-- prettier-ignore-start -->\n\n| a |\n|--|\n\n<!-- prettier-ignore-end -->\n",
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
    "g.md:3:1 markdown-directive",
    "g.md:7:1 markdown-directive",
    "h.md:3:1 markdown-directive",
    "h.md:8:1 markdown-directive",
  ]);
});

/** @hime5 msch.test.directives.passes-quoted-comments */
const passesQuotedComments = Effect.gen(function* passesQuotedComments() {
  const findings = yield* findingsFor({
    "b.md": "# B\n\n<!-- markdownlint-disable -->\ntext\n",
    "c.md":
      "# C\n\nWrite `<!-- textlint-disable -->` to stop every rule.\n\n```md\n<!-- textlint-disable -->\n```\n",
    "d.md": "# D\n\n<!-- textlint-disabled-by-hand -->\n",
    "fixtures/e.md": "<!-- textlint-disable -->\n",
    "CHANGELOG.md": "<!-- textlint-disable -->\n",
    "src/note.txt": "<!-- textlint-disable -->\n",
  });

  expect(findings).toStrictEqual([]);
});

layer(fixtureLayer)("markdown directives", (it) => {
  it.effect(
    "flags every comment that turns a check or the formatter off",
    () => flagsEveryDisableComment,
  );

  it.effect(
    "passes quoted examples, fixtures, other file types and comments that turn nothing off",
    () => passesQuotedComments,
  );
});
