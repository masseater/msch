import { noop, runOf, workflowRule } from "@r_masseater/fu4-rules/rules";
import { launchesIn } from "@r_masseater/msch-workspace/shell-launches";
import { Option, pipe } from "effect";

type Visitor = ReturnType<Parameters<typeof workflowRule>[0]["visitor"]>;

/** @hime5 msch.workflow-script.one-command */
const ONE_COMMAND = 1;

/** @hime5 msch.workflow-script.message */
const MESSAGE =
  "runs more than one command. Keep a step to one command, `vp run <task>` or `vp exec <bin>`, and put the logic in a Vite+ task in TypeScript.";

const runsMoreThanOneCommand = (text: string): boolean => launchesIn(text).length > ONE_COMMAND;

/**
 * @hime5 msch.workflow-script.rule
 * @internal
 */
export const workflowScript = workflowRule({
  description: "Reports a run step with more than one command, because the logic belongs in a task",
  visitor: (fail): Visitor => ({
    ...noop(),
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
