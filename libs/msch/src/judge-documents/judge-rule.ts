import type { problemAtPosition } from "@r_masseater/repo-kit/problem";

type RuleName = Parameters<typeof problemAtPosition>[0];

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
}

/** @hime5 msch.judge-rule.agent-judge-rule */
export interface AgentJudgeRule extends RuleBase {
  readonly kind: "agent";
  readonly context: readonly string[];
}

/** @hime5 msch.judge-rule.judge-rule */
export type JudgeRule = DecisionJudgeRule | AgentJudgeRule;
