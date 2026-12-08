import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkAgentDocsLength } from "./agent-docs-length.ts";

/** @hime5 msch.test.agent-docs-length.recommended-lines Longest an agent doc may be before it is reported. */
const RECOMMENDED_LINES = 200;

/** @hime5 msch.test.agent-docs-length.one-more Single extra line that pushes a doc just past the limit. */
const ONE_MORE = 1;

/** @hime5 msch.test.agent-docs-length.over Length just above the limit, which must be reported. */
const OVER = RECOMMENDED_LINES + ONE_MORE;

/** @hime5 msch.test.agent-docs-length.far-over Length well above the limit, given to a doc that is not an agent doc and so must pass. */
const FAR_OVER = RECOMMENDED_LINES + RECOMMENDED_LINES;

const linesOf = (count: number): string =>
  `${pipe(
    Arr.makeBy(count, (index) => `- rule ${String(index)}`),
    Arr.join("\n"),
  )}\n`;

/** @hime5 msch.test.agent-docs-length.flags-long-agent-docs Checks that only the root AGENTS.md past the limit is reported, at its first extra line, while a doc at the limit and other Markdown pass. */
const flagsLongAgentDocs = Effect.gen(function* flagsLongAgentDocs() {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    "AGENTS.md": linesOf(OVER),
    "CLAUDE.md": "@AGENTS.md\n",
    "apps/site/AGENTS.md": linesOf(RECOMMENDED_LINES),
    "docs/guide.md": linesOf(FAR_OVER),
  });
  const problems = yield* checkAgentDocsLength(root);

  expect(
    pipe(
      sortProblems(problems),
      Arr.map(
        (problem) =>
          `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
      ),
    ),
  ).toStrictEqual(["AGENTS.md:201 agent-docs-length"]);
});

layer(fixtureLayer)("agent docs length", (it) => {
  it.effect("flags AGENTS.md and CLAUDE.md over 200 lines", () => flagsLongAgentDocs);
});
