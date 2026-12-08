import { NOOP, actionOf, runOf, workflowRule } from "@r_masseater/fu4/rules";
import type { Visitor } from "@r_masseater/fu4/rules";
import { Option, pipe } from "effect";

/** @hime5 msch.workflow-commit.git-write Matches a git commit or push in a run step, allowing global options before the subcommand. */
const GIT_WRITE = /\bgit\s+(?:-{1,2}\S+\s+(?:\S+\s+)?)*(?:commit|push)\b/u;

/** @hime5 msch.workflow-commit.commit-action Matches a marketplace action whose name says it commits or pushes. */
const COMMIT_ACTION = /^[^@/]+\/[^@]*(?:commit|push)[^@]*(?:@|$)/iu;

/** @hime5 msch.workflow-commit.message Explains why bot commits from CI are harmful and that generated files should be regenerated in a commit hook. */
const MESSAGE =
  "commits or pushes from a workflow. A bot commit leaves generated files out of review and races the next push. Regenerate the files in a commit hook (for example `.vite-hooks/pre-commit`) so they land in the author's commit, and let CI only check that they are current.";

/** @hime5 msch.workflow-commit.rule Rule that reports steps committing or pushing from a workflow. @internal */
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
            Option.filter(({ value }) => GIT_WRITE.test(value)),
            Option.zipRight(position),
          );
        }),
      );
      const commits = pipe(
        actionOf(step),
        Option.flatMap(({ uses }) => Option.fromNullishOr(uses)),
        Option.filter(({ value }) => COMMIT_ACTION.test(value)),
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
