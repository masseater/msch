import { run } from "@r_masseater/node-repo/process";
import { Array as Arr, Effect } from "effect";

import { changedSinceRelease } from "./find-changes/index.ts";

/** @internal */
export const changedDependencies = Effect.fn(function* changedDependencies(
  ref: string,
  names: readonly string[],
) {
  if (Arr.isReadonlyArrayEmpty(names)) {
    return [];
  }
  const head = yield* run("git", ["rev-parse", `${ref}^{commit}`]);
  return yield* changedSinceRelease(head, names);
});
