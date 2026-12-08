import { NOOP, runOf, workflowRule } from "@r_masseater/fu4/rules";
import type { Visitor } from "@r_masseater/fu4/rules";
import { Array as Arr, Option, String as Str, pipe } from "effect";

/**
 * Matches shell operators that join several commands on one line.
 * @hime5 msch.workflow-script.command-chain
 */
const COMMAND_CHAIN = /&&|\|\||;|\|/u;

/**
 * Matches expressions and quoted strings, removed before looking for shell operators so their
 * contents do not count.
 * @hime5 msch.workflow-script.quoted
 */
const QUOTED = /\$\{\{.*?\}\}|"(?:[^"\\]|\\.)*"|'[^']*'/gu;

/**
 * Prefix of a shell comment line, which does not count as a command.
 * @hime5 msch.workflow-script.comment
 */
const COMMENT = "#";

/**
 * Most command lines a run step may hold.
 * @hime5 msch.workflow-script.one-command
 */
const ONE_COMMAND = 1;

/**
 * Asks for one command per step and for the logic to move into a TypeScript task.
 * @hime5 msch.workflow-script.message
 */
const MESSAGE =
  "runs more than one command. Keep a step to one command, `vp run <task>` or `vp exec <bin>`, and put the logic in a Vite+ task in TypeScript.";

/** Tells whether a trimmed script line runs something, skipping blanks and comments. */
const isCommand = (line: string): boolean => Str.isNonEmpty(line) && !Str.startsWith(COMMENT)(line);

/** Tells whether a line joins several commands with shell operators outside quotes. */
const chainsCommands = (line: string): boolean =>
  COMMAND_CHAIN.test(Str.replaceAll(QUOTED, "")(line));

/** Tells whether a run script has several command lines or chains commands on one line. */
const runsMoreThanOneCommand = (text: string): boolean => {
  const lines = pipe(Str.split("\n")(text), Arr.map(Str.trim), Arr.filter(isCommand));
  return lines.length > ONE_COMMAND || pipe(lines, Arr.some(chainsCommands));
};

/**
 * Rule that reports run steps holding more than one command, since logic belongs in a task.
 * @internal
 * @hime5 msch.workflow-script.rule
 */
export const workflowScript = workflowRule({
  description: "Reports a run step with more than one command, because the logic belongs in a task",
  visitor: (fail): Visitor => ({
    ...NOOP,
    step: (step): void => {
      const runs = pipe(
        runOf(step),
        Option.flatMap(({ run }) => Option.fromNullishOr(run)),
        Option.filter(({ value }) => runsMoreThanOneCommand(value)),
        Option.toArray,
      );
      for (const found of runs) {
        fail(found, MESSAGE);
      }
    },
  }),
});
