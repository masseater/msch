import { Array as Arr, Effect } from "effect";

import { checkInheritedCompilerOptions } from "./inherited-compiler-options.ts";
import { checkSharedTsconfig } from "./shared-tsconfig.ts";

/** @internal */
export const checkTsconfigs = Effect.fn(function* checkTsconfigs(root: string) {
  const found = yield* Effect.all(
    [checkInheritedCompilerOptions(root), checkSharedTsconfig(root)],
    { concurrency: "unbounded" },
  );
  return Arr.flatten(found);
});
