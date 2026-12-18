import { Effect } from "effect";
import { Command } from "effect/cli";

const callers = Effect.fn("callers")(function* callers() {
  const loaded = yield* Effect.promise(() => import("./callers.ts"));
  return yield* loaded.callers();
});

/**
 * @hime5 msch.callers-command.command
 * @internal
 */
export const callersCommand = Command.make("callers", {}, callers).pipe(
  Command.withDescription(
    "Reports what a published package exports or declares as a command or flag that no repository of the owner uses",
  ),
);
