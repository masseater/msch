import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect } from "effect";
import { Argument, Command } from "effect/cli";

import { failWhenAny, reportProblems } from "#/output.ts";

const judge = Effect.fn("judge")(function* judge(input: { readonly cacheDirectory: string }) {
  const files = yield* RepositoryFiles;
  const root = files.resolve(".");
  const [agentQuery, agent, decision, repository, rules] = yield* Effect.promise(() =>
    Promise.all([
      import("@r_masseater/node-repo/agent-query"),
      import("./agent-judge.ts"),
      import("./decision-judge.ts"),
      import("./judge-repository.ts"),
      import("./judge-rules.ts"),
    ]),
  );
  const found = yield* repository.judgeRepository(root, {
    cacheDirectory: files.resolve(input.cacheDirectory),
    rules: rules.JUDGE_RULES,
    decision: decision.DECISION_JUDGE,
    agent: agent.agentJudge(agentQuery.sdkAgentQuery),
  });
  const problems = sortProblems(found);
  yield* reportProblems(root, { problems, json: false });
  return yield* failWhenAny(problems.length);
});

/**
 * @hime5 msch.judge-command.command
 * @internal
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
