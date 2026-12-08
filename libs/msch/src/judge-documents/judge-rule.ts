import type { RuleName } from "@r_masseater/repo-kit/problem";

/** @hime5 msch.judge-rule.rule-base */
export interface RuleBase {
  readonly id: RuleName;
  readonly files: readonly string[];
  readonly question: string;
  readonly message: string;
}

/** @hime5 msch.judge-rule.decision-judge-rule */
export interface DecisionJudgeRule extends RuleBase {
  readonly kind: "decision";
  readonly cutoff: number;
}

/** @hime5 msch.judge-rule.agent-judge-rule */
export interface AgentJudgeRule extends RuleBase {
  readonly kind: "agent";
  readonly context: readonly string[];
}

/** @hime5 msch.judge-rule.judge-rule */
export type JudgeRule = DecisionJudgeRule | AgentJudgeRule;
