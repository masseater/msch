import type { RuleName } from "@r_masseater/repo-kit/problem";

export interface RuleBase {
  readonly id: RuleName;
  readonly files: readonly string[];
  readonly question: string;
  readonly message: string;
}

export interface DecisionJudgeRule extends RuleBase {
  readonly kind: "decision";
  readonly cutoff: number;
}

export interface AgentJudgeRule extends RuleBase {
  readonly kind: "agent";
  readonly context: readonly string[];
}

export type JudgeRule = DecisionJudgeRule | AgentJudgeRule;
