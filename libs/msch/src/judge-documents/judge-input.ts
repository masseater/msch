import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

import type { AgentJudgeRule, DecisionJudgeRule, JudgeRule } from "./judge-rule.ts";

/**
 * @hime5 msch.judge-input.judged-file
 * @internal
 */
export interface JudgedFile {
  readonly name: string;
  readonly text: string;
}

/** @internal */
export interface JudgeInput<Rule extends JudgeRule = JudgeRule> {
  readonly rule: Rule;
  readonly target: JudgedFile;
  readonly context: readonly JudgedFile[];
}

/**
 * @hime5 msch.judge-input.decision-input
 * @internal
 */
export type DecisionInput = JudgeInput<DecisionJudgeRule>;

/**
 * @hime5 msch.judge-input.agent-input
 * @internal
 */
export type AgentInput = JudgeInput<AgentJudgeRule>;

/** @internal */
export const isDecisionInput = (input: JudgeInput): input is DecisionInput =>
  input.rule.kind === "decision";

/** @internal */
export const isAgentInput = (input: JudgeInput): input is AgentInput => input.rule.kind === "agent";

/** @internal */
export const readJudgedFile = Effect.fn("readJudgedFile")(function* readJudgedFile(
  root: string,
  name: string,
) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, name));
  return text.pipe(Option.map((found): JudgedFile => ({ name, text: found })));
});

/** @internal */
export const readJudgedFiles = Effect.fn("readJudgedFiles")(function* readJudgedFiles(
  root: string,
  names: readonly string[],
) {
  const read = yield* Effect.forEach(names, (name) => readJudgedFile(root, name), {
    concurrency: "unbounded",
  });
  return pipe(read, Arr.getSomes);
});
