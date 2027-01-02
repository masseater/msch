import { agentMdRules } from "@r_masseater/agent-md-rules/y8";
import { CHANGELOG_FILE, exempt } from "@r_masseater/msch-vocabulary";
import type { y8 } from "@r_masseater/y8";
import { recommended } from "@r_masseater/y8-rules";
import { Option, pipe } from "effect";

import { coreConcepts } from "./core-concepts.ts";

type Y8Settings = ReturnType<typeof y8>["settings"]["Type"];

type IndexSkill = NonNullable<Parameters<typeof agentMdRules>[0]>;

const indexSkillOf = (indexSkill: Option.Option<string>): IndexSkill =>
  Option.match(indexSkill, {
    onNone: (): IndexSkill => ({}),
    onSome: (index): IndexSkill => ({ index }),
  });

/** @hime5 msch.markdown-config.ignores */
export const MARKDOWN_IGNORES = [".agents/skills/**", CHANGELOG_FILE, "**/CLAUDE.md", ...exempt];

/** @hime5 msch.markdown-config.eval-files */
export const EVAL_FILES = ["**/evals/*/prompt.md", "**/evals/*/graders/*.md"];

export const markdownOf = (indexSkill: Option.Option<string>): Y8Settings => ({
  extends: [recommended(), coreConcepts(), pipe(indexSkill, indexSkillOf, agentMdRules)],
  ignores: MARKDOWN_IGNORES,
  overrides: [{ files: EVAL_FILES, rules: { "markdownlint/MD041": "off" } }],
});
