import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option, Schema } from "effect";
import { Command } from "effect/cli";

const taggedError = Schema.TaggedError;

/** @internal */
export class StaleInstall extends taggedError<StaleInstall, { readonly brand: unique symbol }>()(
  "StaleInstall",
  { message: Schema.String },
) {}

const ci = Effect.fn("ci")(function* ci() {
  const files = yield* RepositoryFiles;
  const root = files.resolve(".");
  const [installed, sync] = yield* Effect.promise(() =>
    Promise.all([import("./installed-version.ts"), import("./sync-ci.ts")]),
  );
  const problem = yield* installed.installedVersionProblem(root);
  if (Option.isSome(problem)) {
    return yield* StaleInstall.make({ message: problem.value });
  }
  return yield* sync.syncCi(root);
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
