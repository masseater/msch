import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Option, String as Str, pipe } from "effect";

import { agentDocProblems } from "#/shared/lib/agent-docs.ts";

/**
 * Longest agent instructions file Claude Code recommends, beyond which context is wasted and rules
 * are followed less.
 * @hime5 msch.agent-docs-length.recommended-lines
 */
const RECOMMENDED_LINES = 200;

/**
 * One-based offset that turns counts into line and column positions.
 * @hime5 msch.agent-docs-length.first
 */
const FIRST = 1;

/**
 * Rule that flags agent instructions files longer than recommended.
 * @hime5 msch.agent-docs-length.rule
 */
const RULE: RuleName = "agent-docs-length";

/** Counts lines of a document, ignoring trailing blank lines. */
const lineCount = (source: string): number => pipe(Str.trimEnd(source), Str.split("\n")).length;

/**
 * Reports a too-long agent document at the first line past the limit, with advice on what to cut.
 */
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

/**
 * Flags every AGENTS.md or CLAUDE.md of the repository that runs past the recommended length.
 * @internal
 */
export const checkAgentDocsLength = (root: string): ReturnType<typeof agentDocProblems> =>
  agentDocProblems(root, (file) => (source) => problemFor(file)(lineCount(source)));
