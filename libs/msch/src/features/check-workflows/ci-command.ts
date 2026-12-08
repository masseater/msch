import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option, Schema } from "effect";
import { Command } from "effect/cli";

import { installedVersionProblem } from "./model/installed-version.ts";
import { syncCi } from "./model/sync-ci.ts";

/** Base for the error raised when the installed msch is older than the repository expects. */
const taggedError = Schema.TaggedError;

/** @internal */
export class StaleInstall extends taggedError<StaleInstall, { readonly brand: unique symbol }>()(
  "StaleInstall",
  { message: Schema.String },
) {}

/**
 * Refuses to run on a stale install and otherwise brings the workflows in line with the shared
 * actions.
 */
const ci = Effect.fn("ci")(function* ci() {
  const files = yield* RepositoryFiles;
  const root = files.resolve(".");
  const problem = yield* installedVersionProblem(root);
  if (Option.isSome(problem)) {
    return yield* StaleInstall.make({ message: problem.value });
  }
  return yield* syncCi(root);
});

/**
 * CLI command that syncs the repository workflows with the shared setup action and queue workflows.
 * @internal
 * @hime5 msch.ci-command.command
 */
export const ciCommand = Command.make("ci", {}, ci).pipe(
  Command.withDescription(
    "Puts the shared setup action into every job that runs vp, drops the hand-written Actions caches and writes the callers of the shared queue workflows",
  ),
);
