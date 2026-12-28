import { Array as Arr, Effect, Schema, pipe } from "effect";

import type { VersionedPackageJson } from "./manifest.ts";
import { RELEASE_DIR, bundledNativesOf } from "./native-package.ts";
import { pack } from "./pack.ts";
import { nativeFileOf } from "./platforms.ts";
import { filesIn } from "./tarball.ts";

const taggedError = Schema.TaggedError;

/** @internal */
export class MissingNatives extends taggedError<
  MissingNatives,
  { readonly brand: unique symbol }
>()("MissingNatives", { message: Schema.String }) {}

const missingMessage = (
  { name, version }: VersionedPackageJson,
  missing: readonly string[],
): string =>
  `${name}@${version} would go to npm without ${Arr.join(missing, ", ")}. Its package.json lists ${RELEASE_DIR} in files, so the package carries the release build of every target itself`;

/** @internal */
export const packedToShip = Effect.fn(function* packedToShip(
  directory: string,
  manifest: VersionedPackageJson,
) {
  const tarball = yield* pack(directory);
  const held = yield* filesIn(tarball);
  const missing = pipe(
    bundledNativesOf(manifest),
    Arr.map((native) => `${RELEASE_DIR}/${nativeFileOf(native)}`),
    Arr.difference(held),
  );
  if (Arr.isReadonlyArrayNonEmpty(missing)) {
    return yield* MissingNatives.make({ message: missingMessage(manifest, missing) });
  }
  return tarball;
});
