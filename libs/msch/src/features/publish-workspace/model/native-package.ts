import { readRawPackageJson, writePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { Array as Arr, Effect, FileSystem, Path, Record as Rec, pipe } from "effect";

import { nativeFields, nativeFileOf, nativeReadme } from "./platforms.ts";
import type { NativePackage } from "./platforms.ts";

/**
 * Folder of a workspace where per-platform native packages are assembled before publishing.
 * @hime5 msch.native-package.npm-dir
 */
const NPM_DIR = "npm";
/**
 * Folder where a workspace's native build places its compiled addons.
 * @internal
 * @hime5 msch.native-package.built-dir
 */
export const BUILT_DIR = "native";
/**
 * Folder where release builds of native addons are placed.
 * @internal
 * @hime5 msch.native-package.release-dir
 */
export const RELEASE_DIR = "native/release";

/**
 * File permission that lets everyone run a shipped program while only the owner may change it.
 * @hime5 msch.native-package.executable-mode
 */
const EXECUTABLE_MODE = 0o755;

/**
 * Manifest fields copied from the main package into each platform package so they share license and
 * links.
 * @hime5 msch.native-package.kept-fields
 */
const KEPT_FIELDS: readonly string[] = ["license", "repository", "homepage", "bugs", "engines"];

/** Reads the main package manifest and keeps only the fields shared with its platform packages. */
const keptFields = Effect.fn("keptFields")(function* keptFields(directory: string) {
  const fields = yield* readRawPackageJson(directory);
  return pipe(
    fields,
    Rec.filter((_value, key) => Arr.contains(KEPT_FIELDS, key)),
  );
});

/** Copies a built binary into its platform package and marks it runnable when it is a program. */
const copyNative = Effect.fn("publish.copyNative")(function* copyNative(
  from: string,
  to: string,
  native: NativePackage,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  yield* fileSystem.copyFile(from, to);
  yield* fileSystem
    .chmod(to, EXECUTABLE_MODE)
    .pipe(Effect.when(Effect.sync(() => native.executable === true)));
});

/**
 * Assembles one platform package with its binary, manifest and README, ready to publish.
 * @internal
 */
export const writeNative = Effect.fn("publish.writeNative")(function* writeNative(
  directory: string,
  native: NativePackage,
  builtIn: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const kept = yield* keptFields(directory);
  const target = path.resolve(directory, NPM_DIR, native.target);
  const file = nativeFileOf(native);
  yield* fileSystem.makeDirectory(target, { recursive: true });
  yield* copyNative(path.join(directory, builtIn, file), path.join(target, file), native);
  yield* Effect.all(
    [
      writePackageJson(target, { ...kept, ...nativeFields(native) }),
      fileSystem.writeFileString(path.join(target, "README.md"), nativeReadme(native)),
    ],
    { concurrency: "unbounded" },
  );
  return target;
});
