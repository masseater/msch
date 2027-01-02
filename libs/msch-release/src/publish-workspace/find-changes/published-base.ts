import { Array as Arr, Effect } from "effect";

import { npmVersions } from "#/publish-workspace/read-registry/index.ts";
import type { Version } from "#/publish-workspace/read-registry/index.ts";
import { raiseBase, releaseBefore } from "#/publish-workspace/release-range.ts";

/** @internal */
export const publishedBase = Effect.fn(function* publishedBase({ name, version }: Version) {
  const published = yield* npmVersions(name);
  return {
    base: raiseBase(version, published),
    previous: releaseBefore(version, published),
    out: Arr.contains(published, version),
  };
});
