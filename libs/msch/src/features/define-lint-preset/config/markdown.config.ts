import { mdlct } from "@r_masseater/mdlct/y8";
import type { MdlctOptions } from "@r_masseater/mdlct/y8";
import type { Y8Config } from "@r_masseater/y8";
import { recommended } from "@r_masseater/y8/presets";
import type { RecommendedOptions } from "@r_masseater/y8/presets";
import { Option } from "effect";

import { exempt } from "#/shared/config/index.ts";

/** Mapping of skill roles to skill names that mdlct checks references against. */
type SkillNames = NonNullable<NonNullable<MdlctOptions["skills"]>["skillNames"]>;

/** Names the index skill when the repository has one. */
const skillNamesOf = (indexSkill: Option.Option<string>): SkillNames =>
  Option.match(indexSkill, {
    onNone: (): SkillNames => ({}),
    onSome: (index): SkillNames => ({ index }),
  });

/**
 * Default AGENTS.md and skill checks: required sections, where commands and stack are listed, and
 * the skill names.
 */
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

/**
 * Markdown files not checked: installed skills, changelogs, CLAUDE.md copies and generally exempt
 * paths.
 * @hime5 msch.markdown-config.ignores
 */
export const MARKDOWN_IGNORES = [".agents/skills/**", "CHANGELOG.md", "**/CLAUDE.md", ...exempt];

/**
 * Overrides turning off the agnix rule that conflicts with this setup.
 * @hime5 msch.markdown-config.rules
 */
export const MARKDOWN_RULES = { "agnix/XP-001": "off" } as const;

/** Options a repository passes to the recommended markdown preset and to mdlct together. */
export interface MarkdownDocs extends RecommendedOptions, MdlctOptions {}

/** Index skill of the repository and its markdown preset options. */
export interface MarkdownOptions {
  readonly indexSkill: Option.Option<string>;
  readonly docs?: MarkdownDocs;
}

/**
 * Builds the y8 config that lints Markdown and agent documents, merging repository options over the
 * defaults.
 */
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
