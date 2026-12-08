import type { AgentQuery } from "@r_masseater/node-repo/agent-query";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";

import { AGENT_CHECKS, runAgentCheck } from "./agent-checks.ts";
import type { AgentCheck } from "./agent-checks.ts";
import { repositoryContext } from "./context.ts";

/**
 * Runs the agent checks one after another so their costs and logs do not interleave.
 * @hime5 msch.check-with-agents.sequential
 */
const SEQUENTIAL = 1;

/**
 * Agent runner, folder where finished steps are kept for resuming, and optionally which checks to
 * run.
 * @internal
 */
export interface CheckWithAgentsSetup {
  readonly query: AgentQuery;
  readonly stateDirectory: string;
  readonly checks?: readonly AgentCheck[];
}

/**
 * Runs every agent-driven review over a repository and gathers their problems into one list.
 * @internal
 */
export const checkWithAgents = Effect.fn("checkWithAgents")(function* checkWithAgents(
  root: string,
  { query, stateDirectory, checks = AGENT_CHECKS }: CheckWithAgentsSetup,
) {
  const files = yield* RepositoryFiles;
  const context = yield* repositoryContext(root);
  const setup = { root, context, step: { query, stateDirectory: files.resolve(stateDirectory) } };
  const found = yield* Effect.forEach(checks, runAgentCheck(setup), { concurrency: SEQUENTIAL });
  return pipe(found, Arr.flatten);
});
