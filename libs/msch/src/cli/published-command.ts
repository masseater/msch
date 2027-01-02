import { reportFindings } from "@r_masseater/node-repo/findings";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect } from "effect";
import { Command } from "effect/cli";

const unpublished = Effect.fn(function* unpublished() {
  const files = yield* RepositoryFiles;
  const root = files.resolve(".");
  const [{ checkUnpublished }, { foundOutcome }] = yield* Effect.promise(() =>
    Promise.all([
      import("@r_masseater/msch-checks/check-published-versions"),
      import("./outcome/index.ts"),
    ]),
  );
  const found = yield* checkUnpublished(root, "change");
  const outcome = yield* foundOutcome(root, found);
  return yield* reportFindings(outcome);
});

/**
 * @hime5 msch.published-command.command
 * @internal
 */
export const publishedCommand = Command.make("published", {}, unpublished).pipe(
  Command.withDescription("Reports a dependency range that no version on npm satisfies"),
);
