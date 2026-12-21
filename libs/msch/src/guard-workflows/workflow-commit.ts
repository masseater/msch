import { NOOP, actionOf, runOf, workflowRule } from "@r_masseater/fu4-rules/rules";
import type { Visitor } from "@r_masseater/fu4-rules/rules";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { simpleCommands } from "#/check-vite-plus/index.ts";

/** @hime5 msch.workflow-commit.message */
const MESSAGE =
  "commits or pushes from a workflow. A bot commit leaves generated files out of review and races the next push. Regenerate the files in a commit hook (for example `.vite-hooks/pre-commit`) so they land in the author's commit, and let CI only check that they are current.";

/** @hime5 msch.workflow-commit.start */
const START = 0;

/** @hime5 msch.workflow-commit.step */
const STEP = 1;

const isGitWriteAfter = (afterGit: readonly string[]): boolean => {
  let skipNext = false;
  for (const word of afterGit) {
    if (word === "commit" || word === "push") {
      return true;
    }
    if (Str.startsWith("-")(word)) {
      skipNext = true;
    } else if (skipNext) {
      skipNext = false;
    } else {
      return false;
    }
  }
  return false;
};

const isGitWrite = (script: string): boolean =>
  pipe(
    simpleCommands(script),
    Arr.some((words) =>
      pipe(
        Arr.findFirstIndex(words, (word) => word === "git"),
        Option.exists((gitIndex) => isGitWriteAfter(Arr.drop(words, gitIndex + STEP))),
      ),
    ),
  );

const isCommitAction = (uses: string): boolean => {
  const beforeRef = Arr.headNonEmpty(Str.split(uses, "@"));
  return pipe(
    beforeRef,
    Str.indexOf("/"),
    Option.filter((slash) => slash > START),
    Option.exists((slash) => {
      const rest = Str.toLowerCase(Str.slice(slash + "/".length)(beforeRef));
      return Str.includes("commit")(rest) || Str.includes("push")(rest);
    }),
  );
};

/**
 * @hime5 msch.workflow-commit.rule
 * @internal
 */
export const workflowCommit = workflowRule({
  description: "Reports git commit, git push and commit actions in a workflow",
  visitor: (fail): Visitor => ({
    ...NOOP,
    step: (step): void => {
      const writes = pipe(
        runOf(step),
        Option.flatMap((exec) => {
          const position = Option.orElse(Option.fromNullishOr(exec.runPosition), () =>
            Option.fromNullishOr(exec.run),
          );
          return Option.fromNullishOr(exec.run).pipe(
            Option.filter(({ value }) => isGitWrite(value)),
            Option.zipRight(position),
          );
        }),
      );
      const commits = pipe(
        actionOf(step),
        Option.flatMap(({ uses }) => Option.fromNullishOr(uses)),
        Option.filter(({ value }) => isCommitAction(value)),
      );
      const flagged = writes.pipe(
        Option.orElse(() => commits),
        Option.toArray,
      );
      for (const found of flagged) {
        fail(found, MESSAGE);
      }
    },
  }),
});
