import { arch, platform } from "node:os";

import { README_FILE } from "@r_masseater/msch-vocabulary";
import { shippedBy } from "@r_masseater/msch-workspace/files-field";
import { readRawPackageJson, writePackageJson } from "@r_masseater/pnpm-files/npm";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Path,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

import type { VersionedPackageJson } from "#/publish-workspace/manifest.ts";
import type { Version } from "#/publish-workspace/read-registry/index.ts";

import { nativeFields, nativeFileOf, nativeName, nativeReadme } from "./platforms.ts";
import type { NativePackage } from "./platforms.ts";

/** @hime5 msch.native-package.npm-dir */
const NPM_DIR = "npm";

/**
 * @hime5 msch.native-package.built-dir
 * @internal
 */
export const BUILT_DIR = "native";

/**
 * @hime5 msch.native-package.release-dir
 * @internal
 */
export const RELEASE_DIR = "native/release";

/** @hime5 msch.native-package.host */
const HOST = `${platform()}-${arch()}`;

/** @hime5 msch.native-package.executable-mode */
const EXECUTABLE_MODE = 0o755;

/** @hime5 msch.native-package.kept-fields */
const KEPT_FIELDS: readonly string[] = ["license", "repository", "homepage", "bugs", "engines"];

const nativesOf = ({ name, version, native }: VersionedPackageJson): readonly NativePackage[] =>
  pipe(
    Option.fromUndefinedOr(native),
    Option.map(({ binary, targets, executable }) =>
      pipe(
        targets,
        Arr.map((target): NativePackage => ({ name, version, binary, target, executable })),
      ),
    ),
    Option.getOrElse((): readonly NativePackage[] => []),
  );

/** @internal */
export const isBundling = (manifest: VersionedPackageJson): boolean => {
  const isShipped = shippedBy(manifest.files ?? []);
  return pipe(
    nativesOf(manifest),
    Arr.some((native) => isShipped(`${RELEASE_DIR}/${nativeFileOf(native)}`)),
  );
};

/** @internal */
export const packageOf = ({ name, version, target }: NativePackage): Version => ({
  name: nativeName(name, target),
  version,
});

/** @internal */
export const separateNativesOf = (manifest: VersionedPackageJson): readonly NativePackage[] =>
  Arr.filter(nativesOf(manifest), () => !isBundling(manifest));

/** @internal */
export const bundledNativesOf = (manifest: VersionedPackageJson): readonly NativePackage[] =>
  Arr.filter(nativesOf(manifest), () => isBundling(manifest));

/** @internal */
export const hostNativeOf = (manifest: VersionedPackageJson): Option.Option<NativePackage> =>
  pipe(
    nativesOf(manifest),
    Arr.findFirst(({ target }) => target === HOST || Str.startsWith(`${HOST}-`)(target)),
  );

const specifierOf =
  (manifest: VersionedPackageJson) =>
  (native: NativePackage): string => {
    if (isBundling(manifest)) {
      return `${native.name}/${BUILT_DIR}/${nativeFileOf(native)}`;
    }
    return packageOf(native).name;
  };

/** @internal */
export const hostAddonOf = (manifest: VersionedPackageJson): Option.Option<string> =>
  pipe(
    hostNativeOf(manifest),
    Option.filter(({ executable }) => executable !== true),
    Option.map(specifierOf(manifest)),
  );

const keptFields = Effect.fn(function* keptFields(directory: string) {
  const fields = yield* readRawPackageJson(directory);
  return pipe(
    fields,
    Rec.filter((_value, key) => Arr.contains(KEPT_FIELDS, key)),
  );
});

/** @internal */
export const copyNative = Effect.fn(function* copyNative(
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

/** @internal */
export const writeNative = Effect.fn(function* writeNative(
  directory: string,
  native: NativePackage,
  { builtIn, root }: { readonly builtIn: string; readonly root: string },
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const kept = yield* keptFields(directory);
  const target = path.resolve(root, NPM_DIR, native.target);
  const file = nativeFileOf(native);
  yield* fileSystem.makeDirectory(target, { recursive: true });
  yield* copyNative(path.join(directory, builtIn, file), path.join(target, file), native);
  yield* Effect.all(
    [
      writePackageJson(target, { ...kept, ...nativeFields(native) }),
      fileSystem.writeFileString(path.join(target, README_FILE), nativeReadme(native)),
    ],
    { concurrency: "unbounded" },
  );
  return target;
});
