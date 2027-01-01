import { checkConfigSettings } from "@r_masseater/msch-checks/check-config-settings";
import { checkDependencyAllowances } from "@r_masseater/msch-checks/check-dependency-allowances";
import { Array as Arr, Effect } from "effect";

/** @internal */
export const checkSettings = Effect.fn(function* checkSettings(root: string) {
  const found = yield* Effect.all([checkConfigSettings(root), checkDependencyAllowances(root)], {
    concurrency: "unbounded",
  });
  return Arr.flatten(found);
});
