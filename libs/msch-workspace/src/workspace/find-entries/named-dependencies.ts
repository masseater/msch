import { Array as Arr, Effect } from "effect";

import { companionCommands } from "./companion-dependencies.ts";
import { fileUses } from "./file-uses.ts";
import type { Owners } from "./file-uses.ts";
import { skillCommands } from "./skill-dependencies.ts";
import { upstreamImports } from "./upstream-dependencies.ts";
import { vendoredImports } from "./vendored-dependencies.ts";

/** @internal */
export const namedDependencies = Effect.fn(function* namedDependencies(
  owners: Owners,
  directories: readonly string[],
) {
  const vendored = yield* vendoredImports(owners.root, directories);
  const readings = [upstreamImports, skillCommands, vendored, companionCommands(owners.root)];
  const found = yield* Effect.forEach(readings, (reading) => fileUses(owners, reading), {
    concurrency: 1,
  });
  return Arr.flatten(found);
});
