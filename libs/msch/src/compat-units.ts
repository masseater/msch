import { Effect } from "effect";

import { compatBuildsOf } from "#/publish-workspace/index.ts";

import type { CompatUnit, PackageUnit } from "./unit-tasks.ts";

/** @internal */
export const compatUnitOf = Effect.fn(function* compatUnitOf(root: string, unit: PackageUnit) {
  const builds = yield* compatBuildsOf(root, unit.directory);
  return { ...unit, builds } satisfies CompatUnit;
});
