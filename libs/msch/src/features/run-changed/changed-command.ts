import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Schema } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { ProblemsFound } from "#/shared/lib/output.ts";

import { runChanged } from "./model/run.ts";

/** @hime5 msch.changed-command.success Exit code of a command that passed. */
const SUCCESS = 0;

/** @hime5 msch.changed-command.one-failure Problem count reported when the command failed. */
const ONE_FAILURE = 1;

/** @hime5 msch.changed-command.no-limit Default batch size that runs all changed sources in one call. */
const NO_LIMIT = Number.POSITIVE_INFINITY;

/** @hime5 msch.changed-command.smallest-limit Smallest batch size accepted, since a batch must hold at least one source file. */
const SMALLEST_LIMIT = 1;

/** @hime5 msch.changed-command.at-least-one Check that rejects a batch size below one. */
const atLeastOne = Schema.isGreaterThanOrEqualTo(SMALLEST_LIMIT);

const BatchSize = Schema.Int.check(atLeastOne);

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

/** @hime5 msch.changed-command.command CLI subcommand that runs a command with the paths of the workspaces whose inputs changed since it last passed. @internal */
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
