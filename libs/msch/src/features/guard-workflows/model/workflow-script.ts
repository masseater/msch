import { NOOP, runOf, workflowRule } from "@r_masseater/fu4/rules";
import type { Visitor } from "@r_masseater/fu4/rules";
import { Array as Arr, Option, String as Str, pipe } from "effect";

const COMMAND_CHAIN = /&&|\|\||;|\|/u;
const QUOTED = /\$\{\{.*?\}\}|"(?:[^"\\]|\\.)*"|'[^']*'/gu;
const COMMENT = "#";
const ONE_COMMAND = 1;
const MESSAGE =
  "runs more than one command. Keep a step to one command, `vp run <task>` or `vp exec <bin>`, and put the logic in a Vite+ task in TypeScript.";

const isCommand = (line: string): boolean => Str.isNonEmpty(line) && !Str.startsWith(COMMENT)(line);

const chainsCommands = (line: string): boolean =>
  COMMAND_CHAIN.test(Str.replaceAll(QUOTED, "")(line));

const runsMoreThanOneCommand = (text: string): boolean => {
  const lines = pipe(Str.split("\n")(text), Arr.map(Str.trim), Arr.filter(isCommand));
  return lines.length > ONE_COMMAND || pipe(lines, Arr.some(chainsCommands));
};

/** @internal */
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
