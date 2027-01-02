import { Option } from "effect";

import { hostNativeOf } from "#/publish-workspace/build-natives/index.ts";
import type { VersionedPackageJson } from "#/publish-workspace/manifest.ts";

/** @internal */
export const buildsNativeForHost = (manifest: VersionedPackageJson): boolean =>
  Option.isSome(hostNativeOf(manifest));
