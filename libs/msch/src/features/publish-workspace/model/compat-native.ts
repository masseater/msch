import { arch, platform } from "node:os";

import { mustSucceed } from "@r_masseater/node-repo/github-workflow";
import type { VersionedPackageJson } from "@r_masseater/node-repo/kestrion";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { BUILT_DIR, writeNative } from "./native-package.ts";
import { pack } from "./pack.ts";

type Entry = readonly [string, string];

interface Built {
  readonly directory: string;
  readonly manifest: VersionedPackageJson;
  readonly binary: string;
  readonly target: string;
  readonly executable: boolean | undefined;
}

/** @hime5 msch.compat-native.host-prefix Platform and architecture prefix of native targets that this machine can build and load. */
const HOST_PREFIX = `${platform()}-${arch()}-`;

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

/** @internal */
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
