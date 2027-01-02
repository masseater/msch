import { Effect, Option } from "effect";

import { builtCommit } from "#/publish-workspace/read-registry/index.ts";
import type { Version } from "#/publish-workspace/read-registry/index.ts";
import { tagCommit } from "#/publish-workspace/tags.ts";
import type { Tags } from "#/publish-workspace/tags.ts";

/** @internal */
export const releaseCommit = Effect.fn(function* releaseCommit(
  tags: Tags,
  tag: string,
  published: Version,
) {
  const tagged = yield* tagCommit(tags, tag);
  if (Option.isSome(tagged)) {
    return tagged;
  }
  const built = yield* builtCommit(published);
  if (Option.isSome(built)) {
    yield* Effect.logInfo(
      `${tag} is missing, so the npm provenance of ${published.name}@${published.version} gives its release commit ${built.value}`,
    );
  }
  return built;
});
