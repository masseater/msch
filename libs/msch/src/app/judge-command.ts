import { sdkAgentQuery } from "@r_masseater/masseater-utils/agent-query";
import { Effect } from "effect";
import { Argument, Command } from "effect/cli";

import {
  DECISION_JUDGE,
  JUDGE_RULES,
  agentJudge,
  judgeRepository,
} from "#/features/judge-documents/index.ts";
import { sortProblems } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

import { jsonFlag } from "./json-flag.ts";
import { failWhenAny, reportProblems } from "./output.ts";

const judge = Effect.fn("judge")(function* judge(input: {
  readonly cacheDirectory: string;
  readonly json: boolean;
}) {
  const files = yield* RepositoryFiles;
  const root = files.resolve(".");
  const found = yield* judgeRepository(root, {
    cacheDirectory: files.resolve(input.cacheDirectory),
    rules: JUDGE_RULES,
    decision: DECISION_JUDGE,
    agent: agentJudge(sdkAgentQuery),
  });
  const problems = sortProblems(found);
  yield* reportProblems(root, { problems, json: input.json });
  return yield* failWhenAny(problems.length);
});

/** @internal */
export const judgeCommand = Command.make(
  "judge",
  {
    cacheDirectory: Argument.String("cache-directory").pipe(
      Argument.withDescription("The directory that keeps the verdicts between runs"),
    ),
    json: jsonFlag,
  },
  judge,
).pipe(
  Command.withDescription(
    "Judges documents against rules that need reading, and reports violations",
  ),
);
