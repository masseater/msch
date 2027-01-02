import { AGENTS_FILE, CLAUDE_FILE } from "@r_masseater/glossary";
import { baseName } from "@r_masseater/quinvaro";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

type Problem = Parameters<typeof describeFinding>[0];

/** @hime5 msch.agent-docs.agent-doc */
const AGENT_DOCS: ReadonlySet<string> = new Set([AGENTS_FILE, CLAUDE_FILE]);

/** @hime5 msch.agent-docs.read-concurrency */
const READ_CONCURRENCY = 16;

export const agentDocProblems = Effect.fn(function* agentDocProblems(
  root: string,
  problemIn: (file: string) => (source: string) => Option.Option<Problem>,
) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const docs = pipe(
    listed,
    Arr.filter((name) => AGENT_DOCS.has(baseName(name))),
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
