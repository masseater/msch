import type { Problem } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

/**
 * Matches agent instruction files, AGENTS.md and CLAUDE.md, anywhere in a repository.
 * @hime5 msch.agent-docs.agent-doc
 */
const AGENT_DOC = /(?:^|\/)(?:AGENTS|CLAUDE)\.md$/u;

/**
 * How many agent instruction files are read at once.
 * @hime5 msch.agent-docs.read-concurrency
 */
const READ_CONCURRENCY = 16;

/**
 * Reads every agent instruction file in a repository and collects the finding a given check reports
 * for each.
 */
export const agentDocProblems = Effect.fn("agentDocProblems")(function* agentDocProblems(
  root: string,
  problemIn: (file: string) => (source: string) => Option.Option<Problem>,
) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const docs = pipe(
    listed,
    Arr.filter((name) => AGENT_DOC.test(name)),
  );
  const found = yield* Effect.forEach(
    docs,
    (name) => {
      const file = files.join(root, name);
      const problemOf = Option.flatMap(problemIn(file));
      return files.readFile(file).pipe(Effect.map(problemOf));
    },
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.getSomes(found);
});
