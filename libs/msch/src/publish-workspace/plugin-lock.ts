import { readVersionedPackageJson } from "@r_masseater/kestrion/npm";
import { run } from "@r_masseater/node-repo/process";
import {
  Array as Arr,
  Console,
  Effect,
  FileSystem,
  Option,
  Path,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

import { PUBLIC_REGISTRY } from "#/registries.ts";
import { PLUGIN_FILE } from "#/workspace/index.ts";

/** @hime5 msch.plugin-lock.packed-root */
const PACKED_ROOT = "package";

/** @hime5 msch.plugin-lock.npm-lock */
const NPM_LOCK = "package-lock.json";

/** @hime5 msch.plugin-lock.minimum-release-age-days */
const MINIMUM_RELEASE_AGE_DAYS = 1;

/** @hime5 msch.plugin-lock.start */
const START = 0;

const scopeOf = (name: string): Option.Option<string> => {
  if (!Str.startsWith("@")(name)) {
    return Option.none();
  }
  return pipe(
    name,
    Str.indexOf("/"),
    Option.filter((slash) => slash > "@".length),
    Option.map((slash) => Str.slice(START, slash + "/".length)(name)),
  );
};

/**
 * @hime5 msch.plugin-lock.plugin-lock
 * @internal
 */
export const PLUGIN_LOCK = "npm-shrinkwrap.json";

/**
 * @hime5 msch.plugin-lock.npm-quiet
 * @internal
 */
export const NPM_QUIET = ["--ignore-scripts", "--no-audit", "--no-fund"];

/** @internal */
export const isPlugin = Effect.fn(function* isPlugin(directory: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* fileSystem.exists(path.join(directory, PLUGIN_FILE));
});

/** @internal */
export const unpacked = Effect.fn(function* unpacked(tarball: string, directory: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fileSystem.makeDirectory(directory, { recursive: true });
  yield* run("tar", ["-xzf", tarball, "-C", directory], { show: true });
  return path.join(directory, PACKED_ROOT);
});

/** @internal */
export const installsDependencies = Effect.fn(function* installsDependencies(root: string) {
  const { dependencies } = yield* readVersionedPackageJson(root);
  return pipe(
    Option.fromUndefinedOr(dependencies),
    Option.exists((held) => !Rec.isEmptyRecord(held)),
  );
});

/**
 * @hime5 msch.plugin-lock.locked
 * @internal
 */
export interface Locked {
  readonly name: string;
  readonly direct: readonly string[];
}

/** @internal */
export const agedFlags = ({ name, direct }: Locked): readonly string[] =>
  pipe(
    scopeOf(name),
    Option.map((scope) => `${scope}*`),
    Option.toArray,
    Arr.appendAll(direct),
    Arr.map((excluded) => `--min-release-age-exclude=${excluded}`),
    Arr.prepend(`--min-release-age=${String(MINIMUM_RELEASE_AGE_DAYS)}`),
  );

const npmLock = (root: string, flags: readonly string[]): ReturnType<typeof run> =>
  run(
    "npm",
    ["install", "--package-lock-only", `--registry=${PUBLIC_REGISTRY}`, ...flags, ...NPM_QUIET],
    { cwd: root, show: true },
  );

const lockedOf = Effect.fn(function* lockedOf(root: string) {
  const { name, dependencies } = yield* readVersionedPackageJson(root);
  const direct = Rec.keys(dependencies ?? {});
  if (Arr.isReadonlyArrayEmpty(direct)) {
    return Option.none<Locked>();
  }
  return Option.some<Locked>({ name, direct });
});

const writeLock = Effect.fn(function* writeLock(root: string, locked: Locked) {
  const aged = yield* npmLock(root, agedFlags(locked)).pipe(Effect.isSuccess);
  if (aged) {
    return;
  }
  yield* Console.warn(
    `${locked.name}: no dependency set is a day old, so the lock takes newer versions`,
  );
  yield* npmLock(root, []);
});

/** @internal */
export const lockPlugin = Effect.fn(function* lockPlugin(tarball: string, temporary: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const unpackedTo = path.join(temporary, "locked");
  const root = yield* unpacked(tarball, unpackedTo);
  const locked = yield* lockedOf(root);
  if (Option.isNone(locked)) {
    return;
  }
  yield* writeLock(root, locked.value);
  yield* fileSystem.rename(path.join(root, NPM_LOCK), path.join(root, PLUGIN_LOCK));
  yield* run("tar", ["-czf", tarball, "-C", unpackedTo, PACKED_ROOT], { show: true });
});
