import { hookFlags } from "@r_masseater/node-repo/hook-flags";
import { Flag } from "effect/cli";

/** @hime5 msch.json-flag.json Command-line switch that makes a command print its result as JSON instead of text, off by default. @internal */
export const jsonFlag = Flag.Boolean("json").pipe(
  Flag.withDescription("Prints the result as JSON"),
  Flag.withDefault(false),
);

/** @hime5 msch.json-flag.root-flags Options every msch command accepts: the JSON switch and the flags that tell it runs from a hook. @internal */
export const rootFlags = { json: jsonFlag, ...hookFlags };
