import { arch, platform } from "node:os";

import { mustSucceed } from "@r_masseater/node-repo/github-workflow";
import type { VersionedPackageJson } from "@r_masseater/node-repo/kestrion";
import { Array as Arr, Effect, FileSystem, Option, String as Str, pipe } from "effect";

import { BUILT_DIR, writeNative } from "./native-package.ts";
import { pack } from "./pack.ts";

/** @hime5 msch.compat-native.entry */
type Entry = readonly [string, string];

/** @hime5 msch.compat-native.built */
interface Built {
  readonly directory: string;
  readonly manifest: VersionedPackageJson;
  readonly binary: string;
  readonly target: string;
  readonly executable: boolean | undefined;
}

/** @hime5 msch.compat-native.host-prefix */
const HOST_PREFIX = `${platform()}-${arch()}-`;

const hostNativeOf = (
  manifest: VersionedPackageJson,
): Option.Option<Pick<Built, "binary" | "target" | "executable">> =>
  pipe(
    Option.fromUndefinedOr(manifest.native),
    Option.flatMap(({ binary, targets, executable }) =>
      pipe(
        targets,
        Arr.findFirst(Str.startsWith(HOST_PREFIX)),
        Option.map((target) => ({ binary, target, executable })),
      ),
    ),
  );

const builtOf = (directory: string, manifest: VersionedPackageJson): Option.Option<Built> =>
  pipe(
    hostNativeOf(manifest),
    Option.map(({ binary, target, executable }): Built => ({
      directory,
      manifest,
      binary,
      target,
      executable,
    })),
  );

/** @internal */
export const buildsNativeForHost = (manifest: VersionedPackageJson): boolean =>
  Option.isSome(hostNativeOf(manifest));

/** @hime5 msch.compat-native.packing */
interface Packing {
  readonly built: Built;
  readonly alreadyBuilt: boolean;
}

const packedNative = Effect.fn(function* packedNative({ built, alreadyBuilt }: Packing) {
  const { directory, manifest, binary, target, executable } = built;
  const fileSystem = yield* FileSystem.FileSystem;
  if (!alreadyBuilt) {
    yield* mustSucceed({ command: "vp", args: ["run", "native"], cwd: directory });
  }
  const root = yield* fileSystem.makeTempDirectoryScoped();
  const written = yield* writeNative(
    directory,
    { name: manifest.name, version: manifest.version, binary, target, executable },
    { builtIn: BUILT_DIR, root },
  );
  const tarball = yield* pack(written);
  const entries: readonly Entry[] = [[`${manifest.name}-${target}`, tarball]];
  return entries;
});

/** @internal */
export const nativeTarballs = Effect.fn(function* nativeTarballs(
  directory: string,
  manifest: VersionedPackageJson,
  alreadyBuilt: boolean,
) {
  const none: readonly Entry[] = [];
  return yield* pipe(
    builtOf(directory, manifest),
    Option.match({
      onNone: () => Effect.succeed(none),
      onSome: (built) => packedNative({ built, alreadyBuilt }),
    }),
  );
});
