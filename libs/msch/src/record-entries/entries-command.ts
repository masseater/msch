import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect } from "effect";
import { Command } from "effect/cli";

const entries = Effect.fn("entries")(function* entries() {
  const files = yield* RepositoryFiles;
  const { writeEntries } = yield* Effect.promise(() => import("#/workspace/index.ts"));
  yield* writeEntries(files.resolve("."));
});

/**
 * @hime5 msch.entries-command.command
 * @internal
 */
export const entriesCommand = Command.make("entries", {}, entries).pipe(
  Command.withDescription(
    "Finds the deploy and site entries in the sources and writes them where the config reads them",
  ),
);
