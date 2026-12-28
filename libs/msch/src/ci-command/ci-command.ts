import { syncCi } from "@r_masseater/msch-checks/check-workflows";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option, Schema } from "effect";
import { Command } from "effect/cli";

import { installedVersionProblem } from "./installed-version.ts";

const taggedError = Schema.TaggedError;

/** @internal */
export class StaleInstall extends taggedError<StaleInstall, { readonly brand: unique symbol }>()(
  "StaleInstall",
  { message: Schema.String },
) {}

const ci = Effect.fn(function* ci() {
  const files = yield* RepositoryFiles;
  const root = files.resolve(".");
  const problem = yield* installedVersionProblem(root);
  if (Option.isSome(problem)) {
    return yield* StaleInstall.make({ message: problem.value });
  }
  return yield* syncCi(root);
});

/**
 * @hime5 msch.ci-command.command
 * @internal
 */
export const ciCommand = Command.make("ci", {}, ci).pipe(
  Command.withDescription(
    "Puts the shared setup action into every job that runs vp, drops the hand-written Actions caches and writes the callers of the shared queue workflows",
  ),
);
