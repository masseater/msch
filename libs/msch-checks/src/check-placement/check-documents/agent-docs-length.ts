import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Option, String as Str, pipe } from "effect";

import { agentDocProblems } from "#/agent-docs/index.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.agent-docs-length.recommended-lines */
const RECOMMENDED_LINES = 200;

/** @hime5 msch.agent-docs-length.step */
const STEP = 1;

/** @hime5 msch.agent-docs-length.file-start */
const FILE_START = 1;

/** @hime5 msch.agent-docs-length.rule */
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
      line: RECOMMENDED_LINES + STEP,
      column: FILE_START,
      rule: RULE,
      message: `has ${String(lines)} lines. Claude Code recommends under ${String(RECOMMENDED_LINES)} lines per file: longer files cost context and are followed less reliably. Cut what the code already tells, and move rules shared across repositories into skills.`,
    });
  };

/** @internal */
export const checkAgentDocsLength = (root: string): ReturnType<typeof agentDocProblems> =>
  agentDocProblems(root, (file) => (source) => problemFor(file)(lineCount(source)));
