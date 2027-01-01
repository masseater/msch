import { noop, actionOf, runOf, workflowRule } from "@r_masseater/fu4-rules/rules";
import { launchesIn } from "@r_masseater/msch-workspace/shell-launches";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { beforeRefOf } from "./yaml.ts";

type Visitor = ReturnType<Parameters<typeof workflowRule>[0]["visitor"]>;

/** @hime5 msch.workflow-commit.message */
const MESSAGE =
  "commits or pushes from a workflow. A bot commit leaves generated files out of review and races the next push. Regenerate the files in a commit hook (for example `.vite-hooks/pre-commit`) so they land in the author's commit, and let CI only check that they are current.";

/** @hime5 msch.workflow-commit.start */
const START = 0;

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
    launchesIn(script),
    Arr.some(({ program, args }) => program === "git" && isGitWriteAfter(args)),
  );

const isCommitAction = (uses: string): boolean => {
  const beforeRef = beforeRefOf(uses);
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
    ...noop(),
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
