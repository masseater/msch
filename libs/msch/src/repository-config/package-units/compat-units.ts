import { compatBuildsOf } from "@r_masseater/msch-release/publish-workspace";
import { Effect } from "effect";

import type { CompatUnit, PackageUnit } from "#/repository-config/unit-tasks/index.ts";

/** @internal */
export const compatUnitOf = Effect.fn(function* compatUnitOf(root: string, unit: PackageUnit) {
  const builds = yield* compatBuildsOf(root, unit.directory);
  return { ...unit, builds } satisfies CompatUnit;
});
