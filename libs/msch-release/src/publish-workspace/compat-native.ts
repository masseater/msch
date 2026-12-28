import { run } from "@r_masseater/node-repo/process";
import { Effect, FileSystem, Option, Path } from "effect";

import type { VersionedPackageJson } from "./manifest.ts";
import {
  BUILT_DIR,
  RELEASE_DIR,
  copyNative,
  hostNativeOf,
  isBundling,
  packageOf,
  writeNative,
} from "./native-package.ts";
import { pack } from "./pack.ts";
import { nativeFileOf } from "./platforms.ts";
import type { NativePackage } from "./platforms.ts";
import { repacked, unpacked } from "./tarball.ts";

/** @hime5 msch.compat-native.entry */
type Entry = readonly [string, string];

/** @hime5 msch.compat-native.no-tarballs */
const NO_TARBALLS: readonly Entry[] = [];

/**
 * @hime5 msch.compat-native.outputs
 * @internal
 */
export type Outputs = "fresh" | "built" | "released";

/** @hime5 msch.compat-native.packed-workspace */
interface PackedWorkspace {
  readonly directory: string;
  readonly manifest: VersionedPackageJson;
  readonly tarball: string;
}

/** @hime5 msch.compat-native.source */
interface Source {
  readonly directory: string;
  readonly native: NativePackage;
}

const builtInOf = (outputs: Outputs): string => {
  if (outputs === "released") {
    return RELEASE_DIR;
  }
  return BUILT_DIR;
};

/** @internal */
export const buildsNativeForHost = (manifest: VersionedPackageJson): boolean =>
  Option.isSome(hostNativeOf(manifest));

const packedApart = Effect.fn(function* packedApart(
  { directory, native }: Source,
  builtIn: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const root = yield* fileSystem.makeTempDirectoryScoped();
  const written = yield* writeNative(directory, native, { builtIn, root });
  const tarball = yield* pack(written);
  const entries: readonly Entry[] = [[packageOf(native).name, tarball]];
  return entries;
});

const putInto = Effect.fn(function* putInto(tarball: string, { directory, native }: Source) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const temporary = yield* fileSystem.makeTempDirectoryScoped();
  const root = yield* unpacked(tarball, temporary);
  const file = nativeFileOf(native);
  const release = path.join(root, RELEASE_DIR);
  yield* fileSystem.remove(release, { recursive: true, force: true });
  yield* fileSystem.makeDirectory(release, { recursive: true });
  yield* copyNative(path.join(directory, BUILT_DIR, file), path.join(release, file), native);
  yield* repacked(tarball, temporary);
});

const packedFor = Effect.fn(function* packedFor(
  { directory, manifest, tarball }: PackedWorkspace,
  native: NativePackage,
  outputs: Outputs,
) {
  const source = { directory, native } satisfies Source;
  if (!isBundling(manifest)) {
    return yield* packedApart(source, builtInOf(outputs));
  }
  if (outputs !== "released") {
    yield* putInto(tarball, source);
  }
  return NO_TARBALLS;
});

/** @internal */
export const nativeTarballs = Effect.fn(function* nativeTarballs(
  packed: PackedWorkspace,
  outputs: Outputs,
) {
  const host = hostNativeOf(packed.manifest);
  if (Option.isNone(host)) {
    return NO_TARBALLS;
  }
  if (outputs === "fresh") {
    yield* run("vp", ["run", "native"], { cwd: packed.directory, show: true });
  }
  return yield* packedFor(packed, host.value, outputs);
});
