import type { Y8Config } from "@r_masseater/y8";
import { recommended } from "@r_masseater/y8/presets";
import type { RecommendedOptions } from "@r_masseater/y8/presets";
import { Option } from "effect";

import { exempt } from "#/shared/config/index.ts";

type SkillNames = NonNullable<NonNullable<RecommendedOptions["skills"]>["skillNames"]>;

const skillNamesOf = (indexSkill: Option.Option<string>): SkillNames =>
  Option.match(indexSkill, {
    onNone: (): SkillNames => ({}),
    onSome: (index): SkillNames => ({ index }),
  });

const docsOf = (indexSkill: Option.Option<string>): RecommendedOptions => {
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

export const MARKDOWN_IGNORES = [".agents/skills/**", "CHANGELOG.md", "**/CLAUDE.md", ...exempt];

export const MARKDOWN_RULES = { "agnix/XP-001": "off" } as const;

export interface MarkdownOptions {
  readonly indexSkill: Option.Option<string>;
  readonly published?: readonly string[];
  readonly docs?: RecommendedOptions;
}

export const markdownIgnoresOf = (published: readonly string[]): readonly string[] => [
  ...MARKDOWN_IGNORES,
  ...published,
];

export const markdownOf = ({
  indexSkill,
  published = [],
  docs = {},
}: MarkdownOptions): Y8Config => {
  const base = docsOf(indexSkill);
  return {
    extends: [
      recommended({
        ...base,
        ...docs,
        agents: { ...base.agents, ...docs.agents },
        skills: { ...base.skills, ...docs.skills },
      }),
    ],
    rules: MARKDOWN_RULES,
    reportUnusedDirectives: true,
    ignores: [...markdownIgnoresOf(published)],
  };
};
