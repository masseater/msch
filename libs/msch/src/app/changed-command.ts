import { Effect, Schema } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { runChanged } from "#/features/run-changed/index.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

import { ProblemsFound } from "./output.ts";

const SUCCESS = 0;
const ONE_FAILURE = 1;
const NO_LIMIT = Number.POSITIVE_INFINITY;
const SMALLEST_LIMIT = 1;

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

/** @internal */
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
