import { matcher } from "@r_masseater/quinvaro/glob";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";

import { EVAL_FILES, MARKDOWN_IGNORES } from "./markdown.config.ts";

/** @hime5 msch.test.markdown-config.authority */
const AUTHORITY = "libs/msch/src/define-lint-preset/markdown.config.ts and repository#2281";

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

oracleProperty({
  id: "msch.define-lint-preset.markdown-ignores",
  owns: ["src/define-lint-preset/markdown.config.ts#MARKDOWN_IGNORES"],
  law: {
    statement:
      "MARKDOWN_IGNORES leaves the hand-written root AGENTS.md unignored so y8 and agent-md-rules root rules run on it, while ignoring generated skill directories, CHANGELOG.md, and CLAUDE.md files.",
    authority: AUTHORITY,
    limits: "Evaluated on representative root and ignored markdown paths.",
  },
  histories: {
    enumerated: [
      { path: "AGENTS.md", ignored: false },
      { path: ".agents/skills/example/SKILL.md", ignored: true },
      { path: "CHANGELOG.md", ignored: true },
      { path: "packages/sub/CLAUDE.md", ignored: true },
    ],
  },
  model: (plan) => ({ ignored: plan.ignored }),
  driver: (plan, observe) => {
    observe("ignored", matcher(MARKDOWN_IGNORES)(plan.path));
  },
  check: (_plan, observations, expected): Verdict =>
    differs(
      "ignored",
      "MARKDOWN_IGNORES path matching",
      observedAt(observations, "ignored"),
      expected.ignored,
    ) ?? pass,
});

oracleProperty({
  id: "msch.define-lint-preset.eval-files",
  owns: ["src/define-lint-preset/markdown.config.ts#EVAL_FILES"],
  law: {
    statement:
      "EVAL_FILES names the prompt and the graders of a skill's eval, whose text starts the way a developer types it, and leaves out the files that the eval hands to the agent and the skill itself.",
    authority:
      "https://code.claude.com/docs/en/plugin-evals.md#eval-suite-reference as of 2026-12-28",
    limits: "Evaluated on representative paths of one eval.",
  },
  histories: {
    enumerated: [
      { path: "libs/kit/skills/run-checks/evals/new-check/prompt.md", named: true },
      { path: "libs/kit/skills/run-checks/evals/new-check/graders/runs.md", named: true },
      { path: "libs/kit/skills/run-checks/evals/new-check/start/README.md", named: false },
      { path: "libs/kit/skills/run-checks/SKILL.md", named: false },
    ],
  },
  model: (plan) => ({ named: plan.named }),
  driver: (plan, observe) => {
    observe("named", matcher(EVAL_FILES)(plan.path));
  },
  check: (_plan, observations, expected): Verdict =>
    differs(
      "named",
      "EVAL_FILES path matching",
      observedAt(observations, "named"),
      expected.named,
    ) ?? pass,
});
