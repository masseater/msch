import type { RuleEntry, Y8Config } from "@r_masseater/y8";
import { recommended } from "@r_masseater/y8/presets";
import type { RecommendedOptions } from "@r_masseater/y8/presets";
import { Option } from "effect";

import { indexSkillIn } from "./index-skill.config.ts";

type SkillNames = NonNullable<NonNullable<RecommendedOptions["skills"]>["skillNames"]>;

const skillNamesIn = (root: string): SkillNames =>
  Option.match(indexSkillIn(root), {
    onNone: (): SkillNames => ({}),
    onSome: (index): SkillNames => ({ index }),
  });

const docsIn = (root: string): RecommendedOptions => {
  const skillNames = skillNamesIn(root);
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

const MARKDOWN_IGNORES = [
  ".agents/skills/**",
  "**/fixtures/**",
  "**/upstream/**",
  "CHANGELOG.md",
  "**/CLAUDE.md",
];

export interface MarkdownOptions {
  readonly ignores?: readonly string[];
  readonly rules?: Readonly<Record<string, RuleEntry>>;
  readonly docs?: RecommendedOptions;
}

export const markdownOf = ({ ignores = [], rules = {}, docs = {} }: MarkdownOptions): Y8Config => {
  const base = docsIn(process.cwd());
  return {
    extends: [
      recommended({
        ...base,
        ...docs,
        agents: { ...base.agents, ...docs.agents },
        skills: { ...base.skills, ...docs.skills },
      }),
    ],
    rules: { "agnix/XP-001": "off", ...rules },
    reportUnusedDirectives: true,
    ignores: [...MARKDOWN_IGNORES, ...ignores],
  };
};
