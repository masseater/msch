import { problemInFile } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";

import type { sdkAgentQuery } from "#/agent-query.ts";

import { AGENT_CHECKS, FAILED, runAgentCheck } from "./agent-checks.ts";
import type { AgentCheck } from "./agent-checks.ts";
import { repositoryContext } from "./context.ts";
import type { InstalledPlugin } from "./installed-plugins.ts";

type AgentQuery = typeof sdkAgentQuery;

/** @hime5 msch.check-with-agents.sequential */
const SEQUENTIAL = 1;

/** @hime5 msch.check-with-agents.no-index-skill */
const NO_INDEX_SKILL =
  "No index skill says what this repository aims for, so agents have nothing to compare it with. Enable the plugin that holds it in .claude/settings.json and install it with `claude plugin install`; its skill at skills/<plugin>/SKILL.md is the index skill.";

/**
 * @hime5 msch.check-with-agents.check-with-agents-setup
 * @internal
 */
export interface CheckWithAgentsSetup {
  readonly query: AgentQuery;
  readonly stateDirectory: string;
  readonly plugins: readonly InstalledPlugin[];
  readonly checks?: readonly AgentCheck[];
}

/** @internal */
export const checkWithAgents = Effect.fn(function* checkWithAgents(
  root: string,
  { query, stateDirectory, plugins, checks = AGENT_CHECKS }: CheckWithAgentsSetup,
) {
  const files = yield* RepositoryFiles;
  const context = yield* repositoryContext(root, plugins);
  if (Arr.isReadonlyArrayEmpty(context.indexSkills)) {
    return [problemInFile(FAILED)(root, NO_INDEX_SKILL)];
  }
  const setup = { root, context, step: { query, stateDirectory: files.resolve(stateDirectory) } };
  const found = yield* Effect.forEach(checks, runAgentCheck(setup), { concurrency: SEQUENTIAL });
  return pipe(found, Arr.flatten);
});
