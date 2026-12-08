import { sdkAgentQuery } from "@r_masseater/node-repo/agent-query";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect } from "effect";
import { Argument, Command } from "effect/cli";

import { failWhenAny, reportProblems } from "#/shared/lib/output.ts";

import { agentJudge } from "./model/agent-judge.ts";
import { DECISION_JUDGE } from "./model/decision-judge.ts";
import { judgeRepository } from "./model/judge-repository.ts";
import { JUDGE_RULES } from "./model/judge-rules.ts";

/**
 * Judges the repository's documents with an agent, caching verdicts in a directory, and fails when
 * it reports violations.
 */
const judge = Effect.fn("judge")(function* judge(input: { readonly cacheDirectory: string }) {
  const files = yield* RepositoryFiles;
  const root = files.resolve(".");
  const found = yield* judgeRepository(root, {
    cacheDirectory: files.resolve(input.cacheDirectory),
    rules: JUDGE_RULES,
    decision: DECISION_JUDGE,
    agent: agentJudge(sdkAgentQuery),
  });
  const problems = sortProblems(found);
  yield* reportProblems(root, { problems, json: false });
  return yield* failWhenAny(problems.length);
});

/**
 * CLI command that judges documents against rules that need reading.
 * @internal
 * @hime5 msch.judge-command.command
 */
export const judgeCommand = Command.make(
  "judge",
  {
    cacheDirectory: Argument.String("cache-directory").pipe(
      Argument.withDescription("The directory that keeps the verdicts between runs"),
    ),
  },
  judge,
).pipe(
  Command.withDescription(
    "Judges documents against rules that need reading, and reports violations",
  ),
);
