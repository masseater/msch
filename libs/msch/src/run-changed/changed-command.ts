import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Schema } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { ProblemsFound } from "#/output.ts";

/** @hime5 msch.changed-command.success */
const SUCCESS = 0;

/** @hime5 msch.changed-command.one-failure */
const ONE_FAILURE = 1;

/** @hime5 msch.changed-command.no-limit */
const NO_LIMIT = Number.POSITIVE_INFINITY;

/** @hime5 msch.changed-command.smallest-limit */
const SMALLEST_LIMIT = 1;

/** @hime5 msch.changed-command.at-least-one */
const atLeastOne = Schema.isGreaterThanOrEqualTo(SMALLEST_LIMIT);

/** @hime5 msch.changed-command.batch-size */
const BatchSize = Schema.Int.check(atLeastOne);

const changed = Effect.fn("changed")(function* changed(input: {
  readonly batchSources: number;
  readonly program: string;
  readonly rest: readonly string[];
}) {
  const files = yield* RepositoryFiles;
  const { runChanged } = yield* Effect.promise(() => import("./run.ts"));
  const code = yield* runChanged(files.resolve("."), {
    batchSources: input.batchSources,
    command: [input.program, ...input.rest],
  });
  if (code !== SUCCESS) {
    return yield* ProblemsFound.make({ count: ONE_FAILURE });
  }
  return yield* Effect.void;
});

/**
 * @hime5 msch.changed-command.command
 * @internal
 */
export const changedCommand = Command.make(
  "changed",
  {
    batchSources: Flag.Int("batch-sources").pipe(
      Flag.withDescription("Runs the command in batches of at most this many source files"),
      Flag.withSchema(BatchSize),
      Flag.withDefault(NO_LIMIT),
    ),
    program: Argument.String("command").pipe(
      Argument.withDescription("The command to run, written after --"),
    ),
    rest: Argument.String("argument").pipe(
      Argument.withDescription("The arguments of the command"),
      Argument.variadic(),
    ),
  },
  changed,
).pipe(
  Command.withDescription(
    "Runs a command with the paths of the workspaces whose inputs changed since it last passed",
  ),
);
