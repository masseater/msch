import { Effect } from "effect";
import { Command, Flag } from "effect/cli";

import type { Target } from "./send-usage.ts";

const usage = Effect.fn("usage")(function* usage(input: Target) {
  const loaded = yield* Effect.promise(() => import("./send-usage.ts"));
  return yield* loaded.usage(input);
});

/**
 * @hime5 msch.usage-command.command
 * @internal
 */
export const usageCommand = Command.make(
  "usage",
  {
    endpoint: Flag.String("endpoint").pipe(
      Flag.withDescription("Sends the counters to this OTLP/HTTP base URL"),
    ),
  },
  usage,
).pipe(
  Command.withDescription(
    "Sends the calls that metered libraries counted during the checks, then empties the spool",
  ),
);
