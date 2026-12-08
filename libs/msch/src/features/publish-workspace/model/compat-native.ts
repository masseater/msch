import { arch, platform } from "node:os";

import { mustSucceed } from "@r_masseater/node-repo/github-workflow";
import type { VersionedPackageJson } from "@r_masseater/node-repo/kestrion";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { BUILT_DIR, writeNative } from "./native-package.ts";
import { pack } from "./pack.ts";

/** Package name paired with the path of its packed tarball. */
type Entry = readonly [string, string];

/**
 * Workspace, manifest, binary stem and host target of a native addon to build for the compatibility
 * check.
 */
interface Built {
  readonly directory: string;
  readonly manifest: VersionedPackageJson;
  readonly binary: string;
  readonly target: string;
  readonly executable: boolean | undefined;
}

/**
 * Platform and architecture prefix of native targets that this machine can build and load.
 * @hime5 msch.compat-native.host-prefix
 */
const HOST_PREFIX = `${platform()}-${arch()}-`;

/**
 * Finds the native target of a workspace that matches this host, if the workspace ships native
 * addons.
 */
const builtOf = (directory: string, manifest: VersionedPackageJson): Option.Option<Built> =>
  pipe(
    Option.fromUndefinedOr(manifest.native),
    Option.flatMap(({ binary, targets, executable }) =>
      pipe(
        targets,
        Arr.findFirst(Str.startsWith(HOST_PREFIX)),
        Option.map((target): Built => ({ directory, manifest, binary, target, executable })),
      ),
    ),
  );

/** Builds the host's native addon, writes its per-platform package and packs it. */
const packedNative = Effect.fn("compat.packedNative")(function* packedNative({
  directory,
  manifest,
  binary,
  target,
  executable,
}: Built) {
  yield* mustSucceed({ command: "vp", args: ["run", "native"], cwd: directory });
  const written = yield* writeNative(
    directory,
    { name: manifest.name, version: manifest.version, binary, target, executable },
    BUILT_DIR,
  );
  const tarball = yield* pack(written);
  const entries: readonly Entry[] = [[`${manifest.name}-${target}`, tarball]];
  return entries;
});

/**
 * Tarballs of the per-platform addon packages a workspace needs on this host, empty when it has
 * none.
 * @internal
 */
export const nativeTarballs = Effect.fn("compat.native")(function* nativeTarballs(
  directory: string,
  manifest: VersionedPackageJson,
) {
  const none: readonly Entry[] = [];
  return yield* pipe(
    builtOf(directory, manifest),
    Option.match({ onNone: () => Effect.succeed(none), onSome: packedNative }),
  );
});
