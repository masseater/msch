import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Option, String as Str, pipe } from "effect";

import { agentDocProblems } from "#/shared/lib/agent-docs.ts";

/** @hime5 msch.agent-docs-length.recommended-lines Longest agent instructions file Claude Code recommends, beyond which context is wasted and rules are followed less. */
const RECOMMENDED_LINES = 200;

/** @hime5 msch.agent-docs-length.first One-based offset that turns counts into line and column positions. */
const FIRST = 1;

/** @hime5 msch.agent-docs-length.rule Rule that flags agent instructions files longer than recommended. */
const RULE: RuleName = "agent-docs-length";

const lineCount = (source: string): number => pipe(Str.trimEnd(source), Str.split("\n")).length;

const problemFor =
  (file: string) =>
  (lines: number): Option.Option<Problem> => {
    if (lines <= RECOMMENDED_LINES) {
      return Option.none();
    }
    return Option.some({
      file,
      line: RECOMMENDED_LINES + FIRST,
      column: FIRST,
      rule: RULE,
      message: `has ${String(lines)} lines. Claude Code recommends under ${String(RECOMMENDED_LINES)} lines per file: longer files cost context and are followed less reliably. Cut what the code already tells, and move rules shared across repositories into skills.`,
    });
  };

/** @internal */
export const checkAgentDocsLength = (root: string): ReturnType<typeof agentDocProblems> =>
  agentDocProblems(root, (file) => (source) => problemFor(file)(lineCount(source)));
