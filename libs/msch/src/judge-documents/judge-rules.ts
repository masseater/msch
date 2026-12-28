import type { JudgeRule } from "./judge-rule.ts";

/**
 * @hime5 msch.judge-rules.rules
 * @internal
 */
export const JUDGE_RULES: readonly JudgeRule[] = [
  {
    kind: "agent",
    id: "skill-restates-skill",
    files: ["**/skills/*/SKILL.md"],
    context: ["../*/SKILL.md", "./**/*.md"],
    question:
      "Does this skill state a rule that another skill among the readable files also states in substance, so that two copies of one rule can drift apart? Answer no when the two rules differ in scope or reason, and when this skill only points to the other one.",
    message:
      "Keep each rule in one skill. Replace the copy with a pointer to the skill that owns the rule, or move the rule to where both can follow it.",
  },
];
