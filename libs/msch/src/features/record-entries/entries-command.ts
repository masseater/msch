import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect } from "effect";
import { Command } from "effect/cli";

import { writeEntries } from "#/shared/workspace/index.ts";

const entries = Effect.fn("entries")(function* entries() {
  const files = yield* RepositoryFiles;
  yield* writeEntries(files.resolve("."));
});

/** @hime5 msch.entries-command.command CLI subcommand that finds the deploy and site entries in the sources and writes them where the config reads them. @internal */
export const entriesCommand = Command.make("entries", {}, entries).pipe(
  Command.withDescription(
    "Finds the deploy and site entries in the sources and writes them where the config reads them",
  ),
);
