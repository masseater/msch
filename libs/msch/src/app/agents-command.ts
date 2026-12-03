import { sdkAgentQuery } from "@r_masseater/masseater-utils/agent-query";
import { Effect } from "effect";
import { Argument, Command } from "effect/cli";

import { checkWithAgents } from "#/features/check-with-agents/index.ts";
import { sortProblems } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

import { jsonFlag } from "./json-flag.ts";
import { failWhenAny, reportProblems } from "./output.ts";

const agents = Effect.fn("agents")(function* investigating(input: {
  readonly stateDirectory: string;
  readonly json: boolean;
}) {
  const files = yield* RepositoryFiles;
  const root = files.resolve(".");
  const found = yield* checkWithAgents(root, {
    query: sdkAgentQuery,
    stateDirectory: input.stateDirectory,
  });
  const problems = sortProblems(found);
  yield* reportProblems(root, { problems, json: input.json });
  return yield* failWhenAny(problems.length);
});

/** @internal */
export const agentsCommand = Command.make(
  "agents",
  {
    stateDirectory: Argument.String("state-directory").pipe(
      Argument.withDescription(
        "The directory that keeps each finished step, so a rerun resumes from it",
      ),
    ),
    json: jsonFlag,
  },
  agents,
).pipe(
  Command.withDescription(
    "Has a swarm of agents plan, investigate and refute what the repository's rules and history miss",
  ),
);
