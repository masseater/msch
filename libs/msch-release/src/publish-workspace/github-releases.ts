import { Array as Arr, Effect, Option, Schema, pipe } from "effect";

import { isRoot } from "./manifest.ts";
import { ghApiExists, ghApiLookup, repositoryOf } from "./read-registry/index.ts";

/** @hime5 msch.github-releases.uploaded-state */
const UPLOADED = "uploaded";

/** @hime5 msch.github-releases.release-asset */
const ReleaseAsset = Schema.Struct({ name: Schema.String, state: Schema.String });

/** @hime5 msch.github-releases.release-assets */
const ReleaseAssets = Schema.fromJsonString(Schema.Struct({ assets: Schema.Array(ReleaseAsset) }));

const endpointOf = (repository: string, tag: string): string =>
  `repos/${repository}/releases/tags/${encodeURIComponent(tag)}`;

/** @internal */
export const released = Effect.fn(function* released(tag: string) {
  const repository = yield* repositoryOf;
  return yield* ghApiExists(endpointOf(repository, tag));
});

/** @internal */
export const uploadedAssets = Effect.fn(function* uploadedAssets(tag: string) {
  const repository = yield* repositoryOf;
  const found = yield* ghApiLookup(endpointOf(repository, tag));
  if (Option.isNone(found)) {
    return [];
  }
  const { assets } = yield* Schema.decodeEffect(ReleaseAssets)(found.value);
  return pipe(
    assets,
    Arr.filter(({ state }) => state === UPLOADED),
    Arr.map(({ name }) => name),
  );
});

/** @internal */
export const lacksRelease = Effect.fn(function* lacksRelease(
  directory: string,
  tag: string,
  builds: readonly unknown[],
) {
  if (isRoot(directory)) {
    return !(yield* released(tag));
  }
  if (Arr.isReadonlyArrayEmpty(builds)) {
    return false;
  }
  const uploaded = yield* uploadedAssets(tag);
  return Arr.isReadonlyArrayEmpty(uploaded);
});
