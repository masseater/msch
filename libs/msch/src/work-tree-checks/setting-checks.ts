import { checkConfigSettings } from "@r_masseater/msch-checks/check-config-settings";
import { checkPeerImports } from "@r_masseater/msch-checks/check-peer-imports";
import { Array as Arr, Effect } from "effect";

/** @internal */
export const checkSettings = Effect.fn(function* checkSettings(root: string) {
  const found = yield* Effect.all([checkConfigSettings(root), checkPeerImports(root)], {
    concurrency: "unbounded",
  });
  return Arr.flatten(found);
});
