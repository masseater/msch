import { Effect, Schema } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { verify } from "./verify.ts";

/** @hime5 msch.verify-command.unsharded */
const UNSHARDED = 1;

/** @hime5 msch.verify-command.at-least-one */
const atLeastOne = Schema.isGreaterThanOrEqualTo(UNSHARDED);

/** @hime5 msch.verify-command.count */
const Count = Schema.Int.check(atLeastOne);

/**
 * @hime5 msch.verify-command.command
 * @internal
 */
export const verifyCommand = Command.make(
  "verify",
  {
    task: Argument.String("task").pipe(
      Argument.withDescription("The task whose dependencies run, such as verify"),
    ),
    shard: Flag.Int("shard").pipe(
      Flag.withDescription("The zero-based index of the shard to run when --shards is above 1"),
      Flag.optional,
    ),
    shards: Flag.Int("shards").pipe(
      Flag.withDescription("The number of shards the task is split into"),
      Flag.withSchema(Count),
      Flag.withDefault(UNSHARDED),
    ),
    durations: Flag.String("durations").pipe(
      Flag.withDescription(
        "A JSON file of the measured duration of each task, used to order the tasks and to split them. Every shard needs the same file. Without it all tasks count the same in the split",
      ),
      Flag.optional,
    ),
    report: Flag.String("report").pipe(
      Flag.withDescription(
        "Where to write the tasks that did not run because a task they depend on failed. A shard adds the assignment digest and the durations it measured",
      ),
      Flag.optional,
    ),
  },
  (input) => verify(input).pipe(Effect.asVoid),
).pipe(
  Command.withDescription(
    "Runs a task's dependencies in parallel, starting each only while the CPU and memory have room for it",
  ),
);
