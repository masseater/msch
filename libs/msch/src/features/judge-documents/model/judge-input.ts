import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

import type { AgentJudgeRule, DecisionJudgeRule, JudgeRule } from "./judge-rule.ts";

/**
 * A file given to a judge, by its repository path and its contents.
 * @internal
 */
export interface JudgedFile {
  readonly name: string;
  readonly text: string;
}

/**
 * Everything a judge reads for one question: the rule, the file judged and the files it may
 * consult.
 * @internal
 */
export interface JudgeInput<Rule extends JudgeRule = JudgeRule> {
  readonly rule: Rule;
  readonly target: JudgedFile;
  readonly context: readonly JudgedFile[];
}

/**
 * Question for a rule a single model call decides.
 * @internal
 */
export type DecisionInput = JudgeInput<DecisionJudgeRule>;

/**
 * Question for a rule an agent answers by reasoning over several files.
 * @internal
 */
export type AgentInput = JudgeInput<AgentJudgeRule>;

/**
 * Tells whether a question belongs to a rule decided by a single model call.
 * @internal
 */
export const isDecisionInput = (input: JudgeInput): input is DecisionInput =>
  input.rule.kind === "decision";

/**
 * Tells whether a question belongs to a rule answered by an agent.
 * @internal
 */
export const isAgentInput = (input: JudgeInput): input is AgentInput => input.rule.kind === "agent";

/**
 * Reads a repository file so a judge can see it.
 * @internal
 */
export const readJudgedFile = Effect.fn("readJudgedFile")(function* readJudgedFile(
  root: string,
  name: string,
) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, name));
  return text.pipe(Option.map((found): JudgedFile => ({ name, text: found })));
});

/**
 * Reads several repository files at once for a judge to consult.
 * @internal
 */
export const readJudgedFiles = Effect.fn("readJudgedFiles")(function* readJudgedFiles(
  root: string,
  names: readonly string[],
) {
  const read = yield* Effect.forEach(names, (name) => readJudgedFile(root, name), {
    concurrency: "unbounded",
  });
  return pipe(read, Arr.getSomes);
});
