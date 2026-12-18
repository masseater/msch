import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect } from "effect";
import { Argument, Command } from "effect/cli";

import { failWhenAny, reportProblems } from "#/output.ts";

const agents = Effect.fn("agents")(function* investigating(input: {
  readonly stateDirectory: string;
}) {
  const files = yield* RepositoryFiles;
  const root = files.resolve(".");
  const [agentQuery, checking] = yield* Effect.promise(() =>
    Promise.all([import("@r_masseater/node-repo/agent-query"), import("./check-with-agents.ts")]),
  );
  const found = yield* checking.checkWithAgents(root, {
    query: agentQuery.sdkAgentQuery,
    stateDirectory: input.stateDirectory,
  });
  const problems = sortProblems(found);
  yield* reportProblems(root, { problems, json: false });
  return yield* failWhenAny(problems.length);
});

/**
 * @hime5 msch.agents-command.agents-command
 * @internal
 */
export const agentsCommand = Command.make(
  "agents",
  {
    stateDirectory: Argument.String("state-directory").pipe(
      Argument.withDescription(
        "The directory that keeps each finished step, so a rerun resumes from it",
      ),
    ),
  },
  agents,
).pipe(
  Command.withDescription(
    "Has a swarm of agents plan, investigate and refute what the repository's rules and history miss",
  ),
);
