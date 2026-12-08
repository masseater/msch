import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Schema } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { ProblemsFound } from "#/shared/lib/output.ts";

import { runChanged } from "./model/run.ts";

/**
 * Exit code of a command that passed.
 * @hime5 msch.changed-command.success
 */
const SUCCESS = 0;

/**
 * Problem count reported when the command failed.
 * @hime5 msch.changed-command.one-failure
 */
const ONE_FAILURE = 1;

/**
 * Default batch size that runs all changed sources in one call.
 * @hime5 msch.changed-command.no-limit
 */
const NO_LIMIT = Number.POSITIVE_INFINITY;

/**
 * Smallest batch size accepted, since a batch must hold at least one source file.
 * @hime5 msch.changed-command.smallest-limit
 */
const SMALLEST_LIMIT = 1;

/**
 * Check that rejects a batch size below one.
 * @hime5 msch.changed-command.at-least-one
 */
const atLeastOne = Schema.isGreaterThanOrEqualTo(SMALLEST_LIMIT);

/** Accepted values of the batch-sources flag: whole numbers of at least one. */
const BatchSize = Schema.Int.check(atLeastOne);

/** Runs the given command over the changed workspaces and fails when it exits with an error. */
const changed = Effect.fn("changed")(function* changed(input: {
  readonly batchSources: number;
  readonly program: string;
  readonly rest: readonly string[];
}) {
  const files = yield* RepositoryFiles;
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
 * CLI subcommand that runs a command with the paths of the workspaces whose inputs changed since it
 * last passed.
 * @internal
 * @hime5 msch.changed-command.command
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
