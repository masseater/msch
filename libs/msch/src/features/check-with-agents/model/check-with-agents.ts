import type { AgentQuery } from "@r_masseater/masseater-utils/agent-query";
import { Array as Arr, Effect, pipe } from "effect";

import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

import { AGENT_CHECKS, runAgentCheck } from "./agent-checks.ts";
import type { AgentCheck } from "./agent-checks.ts";
import { repositoryContext } from "./context.ts";

const SEQUENTIAL = 1;

/** @internal */
export interface CheckWithAgentsSetup {
  readonly query: AgentQuery;
  readonly stateDirectory: string;
  readonly checks?: readonly AgentCheck[];
}

/** @internal */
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
