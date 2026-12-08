import { sdkAgentQuery } from "@r_masseater/node-repo/agent-query";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect } from "effect";
import { Argument, Command } from "effect/cli";

import { failWhenAny, reportProblems } from "#/shared/lib/output.ts";

import { checkWithAgents } from "./model/check-with-agents.ts";

/**
 * Runs the agent swarm on the current repository, prints what it found and fails when anything was.
 */
const agents = Effect.fn("agents")(function* investigating(input: {
  readonly stateDirectory: string;
}) {
  const files = yield* RepositoryFiles;
  const root = files.resolve(".");
  const found = yield* checkWithAgents(root, {
    query: sdkAgentQuery,
    stateDirectory: input.stateDirectory,
  });
  const problems = sortProblems(found);
  yield* reportProblems(root, { problems, json: false });
  return yield* failWhenAny(problems.length);
});

/**
 * CLI command that has agents look for problems the rules and history miss, resuming from saved
 * steps.
 * @internal
 * @hime5 msch.agents-command.agents-command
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
