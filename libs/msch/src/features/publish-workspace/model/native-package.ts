import { readRawPackageJson, writePackageJson } from "@r_masseater/masseater-utils/kestrion/npm";
import { Array as Arr, Effect, FileSystem, Path, Record as Rec, pipe } from "effect";

import { nativeFields, nativeFileOf, nativeReadme } from "./platforms.ts";
import type { NativePackage } from "./platforms.ts";

const NPM_DIR = "npm";
/** @internal */
export const BUILT_DIR = "native";
/** @internal */
export const RELEASE_DIR = "native/release";
const KEPT_FIELDS: readonly string[] = ["license", "repository", "homepage", "bugs", "engines"];

const keptFields = Effect.fn("keptFields")(function* keptFields(directory: string) {
  const fields = yield* readRawPackageJson(directory);
  return pipe(
    fields,
    Rec.filter((_value, key) => Arr.contains(KEPT_FIELDS, key)),
  );
});

/** @internal */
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
  yield* fileSystem.copyFile(path.join(directory, builtIn, file), path.join(target, file));
  yield* Effect.all(
    [
      writePackageJson(target, { ...kept, ...nativeFields(native) }),
      fileSystem.writeFileString(path.join(target, "README.md"), nativeReadme(native)),
    ],
    { concurrency: "unbounded" },
  );
  return target;
});
