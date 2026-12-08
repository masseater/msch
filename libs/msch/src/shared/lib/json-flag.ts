import { hookFlags } from "@r_masseater/node-repo/hook-flags";
import { Flag } from "effect/cli";

/**
 * Command-line switch that makes a command print its result as JSON instead of text, off by
 * default.
 * @internal
 * @hime5 msch.json-flag.json
 */
export const jsonFlag = Flag.Boolean("json").pipe(
  Flag.withDescription("Prints the result as JSON"),
  Flag.withDefault(false),
);

/**
 * Options every msch command accepts: the JSON switch and the flags that tell it runs from a hook.
 * @internal
 * @hime5 msch.json-flag.root-flags
 */
export const rootFlags = { json: jsonFlag, ...hookFlags };
