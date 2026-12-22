import { mdlct } from "@r_masseater/mdlct/y8";
import type { MdlctOptions } from "@r_masseater/mdlct/y8";
import type { Y8Settings } from "@r_masseater/y8";
import { recommended } from "@r_masseater/y8-rules";
import type { RecommendedOptions } from "@r_masseater/y8-rules";
import { Option } from "effect";

import { exempt } from "#/config/index.ts";

import { coreConcepts } from "./core-concepts.ts";

type SkillNames = NonNullable<NonNullable<MdlctOptions["skills"]>["skillNames"]>;

const skillNamesOf = (indexSkill: Option.Option<string>): SkillNames =>
  Option.match(indexSkill, {
    onNone: (): SkillNames => ({}),
    onSome: (index): SkillNames => ({ index }),
  });

const agentDocsOf = (indexSkill: Option.Option<string>): MdlctOptions => {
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

/** @hime5 msch.markdown-config.rules */
export const MARKDOWN_RULES = { "agnix/XP-001": "off" } as const;

export interface MarkdownDocs extends RecommendedOptions, MdlctOptions {}

/** @hime5 msch.markdown-config.markdown-options */
export interface MarkdownOptions {
  readonly indexSkill: Option.Option<string>;
  readonly docs?: MarkdownDocs;
}

export const markdownOf = ({ indexSkill, docs = {} }: MarkdownOptions): Y8Settings => {
  const base = agentDocsOf(indexSkill);
  const { agents, skills, ...documents } = docs;
  return {
    extends: [
      recommended(documents),
      coreConcepts(),
      mdlct({
        agents: { ...base.agents, ...agents },
        skills: { ...base.skills, ...skills },
      }),
    ],
    rules: MARKDOWN_RULES,
    reportUnusedDirectives: true,
    ignores: MARKDOWN_IGNORES,
  };
};
