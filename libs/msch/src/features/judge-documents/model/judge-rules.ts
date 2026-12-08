import type { JudgeRule } from "./judge-rule.ts";

/**
 * Probability a decision model must reach before a document is judged to break a rule.
 * @hime5 msch.judge-rules.decision-cutoff
 */
const DECISION_CUTOFF = 0.8;

/**
 * Document rules that a model judges, each with the files it applies to, its question and its
 * message.
 * @internal
 * @hime5 msch.judge-rules.rules
 */
export const JUDGE_RULES: readonly JudgeRule[] = [
  {
    kind: "decision",
    id: "agents-no-task-record",
    files: ["**/AGENTS.md"],
    question:
      "Does this document record finished work, such as a changelog, a dated list of completed tasks or the history of what was changed and why, instead of rules and facts that stay true? Answer no for standing rules, commands and structure, even when a rule names a date or gives the reason it exists.",
    message:
      "Do not add a record of finished work to AGENTS.md. Put the reason for a change in its commit message.",
    cutoff: DECISION_CUTOFF,
  },
  {
    kind: "decision",
    id: "readme-no-code-restatement",
    files: ["**/README.md"],
    question:
      "Does this README list what the code already shows, such as every file, module, exported function, parameter, option or endpoint, instead of saying what the project is, how to start using it and where it is published? Answer no for a short table of entry points that a reader needs before opening the code, and for install and usage commands.",
    message:
      "Do not copy what the code shows into the README. Say what it is, how to start using it and where it is published, and leave parameters, options and file lists to the types and the code.",
    cutoff: DECISION_CUTOFF,
  },
  {
    kind: "decision",
    id: "public-no-personal-email",
    files: ["**/*.md"],
    question:
      "Does this document write out the email address of a real person? Answer no for placeholder domains such as example.com, for noreply and support addresses of a service, and for addresses inside a code sample that only shows a format.",
    message:
      "Do not write a person's email address in a public repository. Point to where the address is kept, such as a secret, a policy or the git configuration.",
    cutoff: DECISION_CUTOFF,
  },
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
