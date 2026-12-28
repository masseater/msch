import { run } from "@r_masseater/node-repo/process";
import { below } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, FileSystem, Path, String as Str, pipe } from "effect";

/** @hime5 msch.tarball.packed-root */
const PACKED_ROOT = "package";

/** @internal */
export const unpacked = Effect.fn(function* unpacked(tarball: string, directory: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fileSystem.makeDirectory(directory, { recursive: true });
  yield* run("tar", ["-xzf", tarball, "-C", directory], { show: true });
  return path.join(directory, PACKED_ROOT);
});

/** @internal */
export const repacked = (tarball: string, directory: string): ReturnType<typeof run> =>
  run("tar", ["-czf", tarball, "-C", directory, PACKED_ROOT], { show: true });

/** @internal */
export const filesIn = Effect.fn(function* filesIn(tarball: string) {
  const listed = yield* run("tar", ["-tzf", tarball]);
  return pipe(Str.split(listed, "\n"), Arr.map(below(PACKED_ROOT)), Arr.getSomes);
});
