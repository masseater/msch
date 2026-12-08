import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  directoryWith,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Record as Rec, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkClaudeLinks } from "./claude-link.ts";

/**
 * Builds a fixture repository with files and symbolic links, then lists the CLAUDE.md link
 * findings.
 */
const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
  links: Readonly<Record<string, string>>,
) {
  const fixtures = yield* FixtureFiles;
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* directoryWith(files);
  yield* Effect.forEach(
    Rec.toEntries(links),
    ([link, target]) => fixtures.symlink(target, repositoryFiles.join(root, link)),
    { concurrency: 1, discard: true },
  );
  yield* fixtures.commitAll(root);
  const problems = yield* checkClaudeLinks(root);
  return pipe(
    sortProblems(problems),
    Arr.map((problem) => `${repositoryFiles.relative(root, problem.file)} ${problem.message}`),
  );
});

/**
 * Content of the agent instructions file the fixtures share.
 * @hime5 msch.test.claude-link.agents-content
 */
const AGENTS = "# repo\n";

/**
 * A CLAUDE.md that is a plain file or links to another file is reported.
 * @hime5 msch.test.claude-link.flags-copies-and-other-targets
 */
const flagsCopiesAndOtherTargets = Effect.gen(function* flagsCopiesAndOtherTargets() {
  const findings = yield* findingsFor(
    { "AGENTS.md": AGENTS, "CLAUDE.md": "@AGENTS.md\n", "apps/site/README.md": "# site\n" },
    { "apps/site/CLAUDE.md": "README.md" },
  );

  expect(findings).toStrictEqual([
    "CLAUDE.md CLAUDE.md must be a symbolic link to AGENTS.md",
    "apps/site/CLAUDE.md CLAUDE.md must be a symbolic link to AGENTS.md",
  ]);
});

/**
 * A CLAUDE.md linking to the AGENTS.md beside it gets no findings.
 * @hime5 msch.test.claude-link.passes-links-to-agents
 */
const passesLinksToAgents = Effect.gen(function* passesLinksToAgents() {
  const findings = yield* findingsFor(
    { "AGENTS.md": AGENTS, "apps/site/AGENTS.md": "# site\n" },
    { "CLAUDE.md": "AGENTS.md", "apps/site/CLAUDE.md": "AGENTS.md" },
  );

  expect(findings).toStrictEqual([]);
});

layer(fixtureLayer)("CLAUDE.md links to AGENTS.md", (it) => {
  it.effect(
    "flags a CLAUDE.md that is a file or links elsewhere",
    () => flagsCopiesAndOtherTargets,
  );

  it.effect("passes a CLAUDE.md that links to AGENTS.md", () => passesLinksToAgents);
});
