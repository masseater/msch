import { mustSucceed } from "@r_masseater/node-repo/github-workflow";
import { readVersionedPackageJson } from "@r_masseater/node-repo/kestrion/npm";
import {
  Array as Arr,
  Console,
  Effect,
  FileSystem,
  Option,
  Path,
  Record as Rec,
  pipe,
} from "effect";

import { PUBLIC_REGISTRY } from "#/shared/lib/registries.ts";

/**
 * Manifest whose presence marks a workspace as a Claude Code plugin that ships a lock file.
 * @hime5 msch.plugin-lock.plugin-file
 */
const PLUGIN_FILE = ".claude-plugin/plugin.json";

/**
 * Folder npm pack puts the package contents in inside a tarball.
 * @hime5 msch.plugin-lock.packed-root
 */
const PACKED_ROOT = "package";

/**
 * Lock file npm writes when installing with only the lock.
 * @hime5 msch.plugin-lock.npm-lock
 */
const NPM_LOCK = "package-lock.json";

/**
 * Days a dependency version must have been out before the plugin lock takes it, to avoid freshly
 * published releases.
 * @hime5 msch.plugin-lock.minimum-release-age-days
 */
const MINIMUM_RELEASE_AGE_DAYS = 1;

/**
 * Pattern that takes the npm scope from a package name, so the plugin's own scope is exempt from
 * the age limit.
 * @hime5 msch.plugin-lock.scope-pattern
 */
const SCOPE = /^@[^/]+\//u;

/**
 * Lock file shipped in a published plugin, which npm honors on install unlike a package lock.
 * @internal
 * @hime5 msch.plugin-lock.plugin-lock
 */
export const PLUGIN_LOCK = "npm-shrinkwrap.json";

/**
 * npm flags that skip install scripts, audits and funding notices while writing the lock.
 * @internal
 * @hime5 msch.plugin-lock.npm-quiet
 */
export const NPM_QUIET = ["--ignore-scripts", "--no-audit", "--no-fund"];

/**
 * Tells whether a workspace is a Claude Code plugin by its plugin manifest.
 * @internal
 */
export const isPlugin = Effect.fn("publish.isPlugin")(function* isPlugin(directory: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* fileSystem.exists(path.join(directory, PLUGIN_FILE));
});

/**
 * Extracts a packed tarball into a folder and returns the package root inside it.
 * @internal
 */
export const unpacked = Effect.fn("publish.unpacked")(function* unpacked(
  tarball: string,
  directory: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fileSystem.makeDirectory(directory, { recursive: true });
  yield* mustSucceed({ command: "tar", args: ["-xzf", tarball, "-C", directory] });
  return path.join(directory, PACKED_ROOT);
});

/**
 * Tells whether a package declares runtime dependencies, which a plugin lock is needed for.
 * @internal
 */
export const installsDependencies = Effect.fn("publish.installsDependencies")(
  function* installsDependencies(root: string) {
    const { dependencies } = yield* readVersionedPackageJson(root);
    return pipe(
      Option.fromUndefinedOr(dependencies),
      Option.exists((held) => !Rec.isEmptyRecord(held)),
    );
  },
);

/**
 * Package name and direct dependencies the plugin lock is written for.
 * @internal
 */
export interface Locked {
  readonly name: string;
  readonly direct: readonly string[];
}

/**
 * npm flags requiring a day-old release, exempting the package's own scope and its direct
 * dependencies.
 * @internal
 */
export const agedFlags = ({ name, direct }: Locked): readonly string[] =>
  pipe(
    Option.fromNullishOr(SCOPE.exec(name)),
    Option.map(([scope]) => `${scope}*`),
    Option.toArray,
    Arr.appendAll(direct),
    Arr.map((excluded) => `--min-release-age-exclude=${excluded}`),
    Arr.prepend(`--min-release-age=${String(MINIMUM_RELEASE_AGE_DAYS)}`),
  );

/** Writes a package lock against the public registry without installing anything. */
const npmLock = (root: string, flags: readonly string[]): ReturnType<typeof mustSucceed> =>
  mustSucceed({
    command: "npm",
    args: [
      "install",
      "--package-lock-only",
      `--registry=${PUBLIC_REGISTRY}`,
      ...flags,
      ...NPM_QUIET,
    ],
    cwd: root,
  });

/** Package name and direct dependencies of a package, or none when it has no dependencies. */
const lockedOf = Effect.fn("publish.lockedOf")(function* lockedOf(root: string) {
  const { name, dependencies } = yield* readVersionedPackageJson(root);
  const direct = Rec.keys(dependencies ?? {});
  if (Arr.isReadonlyArrayEmpty(direct)) {
    return Option.none<Locked>();
  }
  return Option.some<Locked>({ name, direct });
});

/**
 * Writes the lock with the release age limit, retrying without it when no dependency set is old
 * enough.
 */
const writeLock = (root: string, locked: Locked): ReturnType<typeof npmLock> =>
  npmLock(root, agedFlags(locked)).pipe(
    Effect.matchEffect({
      onFailure: () =>
        Console.warn(
          `${locked.name}: no dependency set is a day old, so the lock takes newer versions`,
        ).pipe(Effect.andThen(npmLock(root, []))),
      onSuccess: () => Effect.void,
    }),
  );

/**
 * Unpacks a plugin tarball, adds a shrinkwrap of its dependencies and packs it again.
 * @internal
 */
export const lockPlugin = Effect.fn("publish.lockPlugin")(function* lockPlugin(
  tarball: string,
  temporary: string,
) {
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
  yield* mustSucceed({ command: "tar", args: ["-czf", tarball, "-C", unpackedTo, PACKED_ROOT] });
});
