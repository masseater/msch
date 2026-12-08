import { mdlct } from "@r_masseater/mdlct/y8";
import type { MdlctOptions } from "@r_masseater/mdlct/y8";
import type { Y8Config } from "@r_masseater/y8";
import { recommended } from "@r_masseater/y8/presets";
import type { RecommendedOptions } from "@r_masseater/y8/presets";
import { Option } from "effect";

import { exempt } from "#/shared/config/index.ts";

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

/** @hime5 msch.markdown-config.ignores Markdown files not checked: installed skills, changelogs, CLAUDE.md copies and generally exempt paths. */
export const MARKDOWN_IGNORES = [".agents/skills/**", "CHANGELOG.md", "**/CLAUDE.md", ...exempt];

/** @hime5 msch.markdown-config.rules Overrides turning off the agnix rule that conflicts with this setup. */
export const MARKDOWN_RULES = { "agnix/XP-001": "off" } as const;

export interface MarkdownDocs extends RecommendedOptions, MdlctOptions {}

export interface MarkdownOptions {
  readonly indexSkill: Option.Option<string>;
  readonly docs?: MarkdownDocs;
}

export const markdownOf = ({ indexSkill, docs = {} }: MarkdownOptions): Y8Config => {
  const base = agentDocsOf(indexSkill);
  const { agents, skills, ...documents } = docs;
  return {
    extends: [
      recommended(documents),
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
