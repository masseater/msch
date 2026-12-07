import { sdkAgentQuery } from "@r_masseater/masseater-utils/agent-query";
import { Effect } from "effect";
import { Argument, Command } from "effect/cli";

import { failWhenAny, reportProblems } from "#/shared/lib/output.ts";
import { sortProblems } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

import { agentJudge } from "./model/agent-judge.ts";
import { DECISION_JUDGE } from "./model/decision-judge.ts";
import { judgeRepository } from "./model/judge-repository.ts";
import { JUDGE_RULES } from "./model/judge-rules.ts";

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

/** @internal */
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
