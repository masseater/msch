import { hookFlags } from "@r_masseater/masseater-utils/hook-flags";
import { Flag } from "effect/cli";

/** @internal */
export const jsonFlag = Flag.Boolean("json").pipe(
  Flag.withDescription("Prints the result as JSON"),
  Flag.withDefault(false),
);

/** @internal */
export const rootFlags = { json: jsonFlag, ...hookFlags };
