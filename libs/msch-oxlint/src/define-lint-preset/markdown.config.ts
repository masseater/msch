import { agentMdRules } from "@r_masseater/agent-md-rules/y8";
import { exempt } from "@r_masseater/msch-vocabulary";
import type { y8 } from "@r_masseater/y8";
import { recommended } from "@r_masseater/y8-rules";
import { Option, pipe } from "effect";

import { coreConcepts } from "./core-concepts.ts";

type Y8Settings = ReturnType<typeof y8>["settings"]["Type"];

type AgentMdRulesOptions = NonNullable<Parameters<typeof agentMdRules>[0]>;

type SkillNames = NonNullable<NonNullable<AgentMdRulesOptions["skills"]>["skillNames"]>;

const skillNamesOf = (indexSkill: Option.Option<string>): SkillNames =>
  Option.match(indexSkill, {
    onNone: (): SkillNames => ({}),
    onSome: (index): SkillNames => ({ index }),
  });

const agentDocsOf = (indexSkill: Option.Option<string>): AgentMdRulesOptions => {
  const skillNames = skillNamesOf(indexSkill);
  return {
    agents: {
      sections: [["Tech stack"], ["Commands"], ["Rules"]],
      commands: ["Commands"],
      stack: ["Tech stack"],
      skillNames,
    },
    skills: { skillNames },
  };
};

/** @hime5 msch.markdown-config.ignores */
export const MARKDOWN_IGNORES = [".agents/skills/**", "CHANGELOG.md", "**/CLAUDE.md", ...exempt];

/** @hime5 msch.markdown-config.eval-files */
export const EVAL_FILES = ["**/evals/*/prompt.md", "**/evals/*/graders/*.md"];

export const markdownOf = (indexSkill: Option.Option<string>): Y8Settings => ({
  extends: [recommended(), coreConcepts(), pipe(indexSkill, agentDocsOf, agentMdRules)],
  ignores: MARKDOWN_IGNORES,
  overrides: [{ files: EVAL_FILES, rules: { "markdownlint/MD041": "off" } }],
});
