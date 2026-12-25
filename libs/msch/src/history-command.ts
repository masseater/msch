import { reportFindings } from "@r_masseater/node-repo/findings";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect } from "effect";
import { Command } from "effect/cli";

const compare = Effect.fn(function* compare() {
  const files = yield* RepositoryFiles;
  const { historyOutcome } = yield* Effect.promise(() => import("./history-outcome.ts"));
  const outcome = yield* historyOutcome(files.resolve("."));
  return yield* reportFindings(outcome);
});

/**
 * @hime5 msch.history-command.command
 * @internal
 */
export const historyCommand = Command.make("history", {}, compare).pipe(
  Command.withDescription(
    "Compares the versions and the migrations with the commit that HEAD shares with VPA_BASE or main",
  ),
);
