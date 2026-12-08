import { NOOP, runOf, workflowRule } from "@r_masseater/fu4/rules";
import type { Visitor } from "@r_masseater/fu4/rules";
import { Array as Arr, Option, String as Str, pipe } from "effect";

/** @hime5 msch.workflow-script.command-chain Matches shell operators that join several commands on one line. */
const COMMAND_CHAIN = /&&|\|\||;|\|/u;

/** @hime5 msch.workflow-script.quoted Matches expressions and quoted strings, removed before looking for shell operators so their contents do not count. */
const QUOTED = /\$\{\{.*?\}\}|"(?:[^"\\]|\\.)*"|'[^']*'/gu;

/** @hime5 msch.workflow-script.comment Prefix of a shell comment line, which does not count as a command. */
const COMMENT = "#";

/** @hime5 msch.workflow-script.one-command Most command lines a run step may hold. */
const ONE_COMMAND = 1;

/** @hime5 msch.workflow-script.message Asks for one command per step and for the logic to move into a TypeScript task. */
const MESSAGE =
  "runs more than one command. Keep a step to one command, `vp run <task>` or `vp exec <bin>`, and put the logic in a Vite+ task in TypeScript.";

const isCommand = (line: string): boolean => Str.isNonEmpty(line) && !Str.startsWith(COMMENT)(line);

const chainsCommands = (line: string): boolean =>
  COMMAND_CHAIN.test(Str.replaceAll(QUOTED, "")(line));

const runsMoreThanOneCommand = (text: string): boolean => {
  const lines = pipe(Str.split("\n")(text), Arr.map(Str.trim), Arr.filter(isCommand));
  return lines.length > ONE_COMMAND || pipe(lines, Arr.some(chainsCommands));
};

/** @hime5 msch.workflow-script.rule Rule that reports run steps holding more than one command, since logic belongs in a task. @internal */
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
