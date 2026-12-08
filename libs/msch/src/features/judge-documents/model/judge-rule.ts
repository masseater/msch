import type { RuleName } from "@r_masseater/repo-kit/problem";

/**
 * Fields every document judgment rule has: its name, the files it covers, the question asked and
 * the message reported.
 */
export interface RuleBase {
  readonly id: RuleName;
  readonly files: readonly string[];
  readonly question: string;
  readonly message: string;
}

/** Rule a decision model answers with a probability that is compared against a cutoff. */
export interface DecisionJudgeRule extends RuleBase {
  readonly kind: "decision";
  readonly cutoff: number;
}

/** Rule an agent answers after reading extra context files. */
export interface AgentJudgeRule extends RuleBase {
  readonly kind: "agent";
  readonly context: readonly string[];
}

/** Document judgment rule of either kind. */
export type JudgeRule = DecisionJudgeRule | AgentJudgeRule;
