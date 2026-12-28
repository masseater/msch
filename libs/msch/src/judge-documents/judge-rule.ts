import type { problemAtPosition } from "@r_masseater/repo-kit/problem";

type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.judge-rule.rule-base */
export interface RuleBase {
  readonly id: RuleName;
  readonly files: readonly string[];
  readonly question: string;
  readonly message: string;
}

/** @hime5 msch.judge-rule.agent-judge-rule */
export interface AgentJudgeRule extends RuleBase {
  readonly kind: "agent";
  readonly context: readonly string[];
}

/** @hime5 msch.judge-documents.rule-definition */
export type JudgeRule = AgentJudgeRule;
