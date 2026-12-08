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

/** @hime5 msch.plugin-lock.plugin-file Manifest whose presence marks a workspace as a Claude Code plugin that ships a lock file. */
const PLUGIN_FILE = ".claude-plugin/plugin.json";

/** @hime5 msch.plugin-lock.packed-root Folder npm pack puts the package contents in inside a tarball. */
const PACKED_ROOT = "package";

/** @hime5 msch.plugin-lock.npm-lock Lock file npm writes when installing with only the lock. */
const NPM_LOCK = "package-lock.json";

/** @hime5 msch.plugin-lock.minimum-release-age-days Days a dependency version must have been out before the plugin lock takes it, to avoid freshly published releases. */
const MINIMUM_RELEASE_AGE_DAYS = 1;

/** @hime5 msch.plugin-lock.scope-pattern Pattern that takes the npm scope from a package name, so the plugin's own scope is exempt from the age limit. */
const SCOPE = /^@[^/]+\//u;

/** @hime5 msch.plugin-lock.plugin-lock Lock file shipped in a published plugin, which npm honors on install unlike a package lock. @internal */
export const PLUGIN_LOCK = "npm-shrinkwrap.json";

/** @hime5 msch.plugin-lock.npm-quiet npm flags that skip install scripts, audits and funding notices while writing the lock. @internal */
export const NPM_QUIET = ["--ignore-scripts", "--no-audit", "--no-fund"];

/** @internal */
export const isPlugin = Effect.fn("publish.isPlugin")(function* isPlugin(directory: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* fileSystem.exists(path.join(directory, PLUGIN_FILE));
});

/** @internal */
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

/** @internal */
export const installsDependencies = Effect.fn("publish.installsDependencies")(
  function* installsDependencies(root: string) {
    const { dependencies } = yield* readVersionedPackageJson(root);
    return pipe(
      Option.fromUndefinedOr(dependencies),
      Option.exists((held) => !Rec.isEmptyRecord(held)),
    );
  },
);

/** @internal */
export interface Locked {
  readonly name: string;
  readonly direct: readonly string[];
}

/** @internal */
export const agedFlags = ({ name, direct }: Locked): readonly string[] =>
  pipe(
    Option.fromNullishOr(SCOPE.exec(name)),
    Option.map(([scope]) => `${scope}*`),
    Option.toArray,
    Arr.appendAll(direct),
    Arr.map((excluded) => `--min-release-age-exclude=${excluded}`),
    Arr.prepend(`--min-release-age=${String(MINIMUM_RELEASE_AGE_DAYS)}`),
  );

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

const lockedOf = Effect.fn("publish.lockedOf")(function* lockedOf(root: string) {
  const { name, dependencies } = yield* readVersionedPackageJson(root);
  const direct = Rec.keys(dependencies ?? {});
  if (Arr.isReadonlyArrayEmpty(direct)) {
    return Option.none<Locked>();
  }
  return Option.some<Locked>({ name, direct });
});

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

/** @internal */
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
