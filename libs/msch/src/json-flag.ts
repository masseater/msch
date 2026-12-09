import { hookFlags } from "@r_masseater/node-repo/hook-flags";
import { Flag } from "effect/cli";

/**
 * @hime5 msch.json-flag.json
 * @internal
 */
export const jsonFlag = Flag.Boolean("json").pipe(
  Flag.withDescription("Prints the result as JSON"),
  Flag.withDefault(false),
);

/**
 * @hime5 msch.json-flag.root-flags
 * @internal
 */
export const rootFlags = { json: jsonFlag, ...hookFlags };
