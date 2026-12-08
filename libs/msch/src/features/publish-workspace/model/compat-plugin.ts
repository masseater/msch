import { mustSucceed } from "@r_masseater/node-repo/github-workflow";
import type { VersionedPackageJson } from "@r_masseater/node-repo/kestrion";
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

import { IncompatiblePackage, smokeTargetsOf } from "./compat-manifest.ts";
import { BIN_ARGUMENTS, CRASH, loadsCleanly } from "./compat-start.ts";
import type { Tarballs } from "./compat-workspace.ts";
import { NPM_QUIET, PLUGIN_LOCK, installsDependencies, isPlugin, unpacked } from "./plugin-lock.ts";

/**
 * File name npm ci requires, under which the plugin's own lock is copied before installing.
 * @hime5 msch.compat-plugin.npm-lock
 */
const NPM_LOCK = "package-lock.json";

/**
 * Installs a Claude Code plugin's dependencies from its packed lock the way Claude Code would,
 * failing when the tarball lacks that lock.
 */
const installed = Effect.fn("compat.pluginInstalled")(function* installed(
  name: string,
  root: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const lock = path.join(root, PLUGIN_LOCK);
  if (!(yield* fileSystem.exists(lock))) {
    return yield* IncompatiblePackage.make({
      message: `${name} is a Claude Code plugin with dependencies, but its tarball has no ${PLUGIN_LOCK}, so Claude Code installs none of them`,
    });
  }
  yield* fileSystem.copyFile(lock, path.join(root, NPM_LOCK));
  return yield* mustSucceed({ command: "npm", args: ["ci", ...NPM_QUIET], cwd: root });
});

/**
 * Starts every bin of an unpacked plugin with probe arguments and fails when one cannot load or
 * crashes.
 */
const startsBins = Effect.fn("compat.pluginBins")(function* startsBins(
  manifest: VersionedPackageJson,
  root: string,
) {
  const path = yield* Path.Path;
  const startOf = (file: string): readonly (readonly string[])[] => {
    const started = Arr.prepend(path.join(root, file));
    return pipe(BIN_ARGUMENTS, Arr.map(started));
  };
  const runs = pipe(smokeTargetsOf(manifest).bins, Arr.flatMap(startOf));
  yield* Effect.forEach(
    runs,
    (args) => loadsCleanly({ runtime: process.execPath, consumer: root, failure: CRASH, args }),
    { concurrency: 1, discard: true },
  );
});

/**
 * Unpacks a Claude Code plugin's tarball, installs it as Claude Code caches it and checks that its
 * bins start, skipping packages that are not plugins.
 * @internal
 */
export const checkPluginInstall = Effect.fn("compat.plugin")(function* checkPluginInstall(
  directory: string,
  manifest: VersionedPackageJson,
  tarballs: Tarballs,
) {
  const tarball = Rec.get(tarballs, manifest.name);
  if (!(yield* isPlugin(directory)) || Option.isNone(tarball)) {
    return;
  }
  const fileSystem = yield* FileSystem.FileSystem;
  const cache = yield* fileSystem.makeTempDirectoryScoped();
  const root = yield* unpacked(tarball.value, cache);
  if (yield* installsDependencies(root)) {
    yield* installed(manifest.name, root);
  }
  yield* Console.log(`${manifest.name} plugin: installed the way Claude Code caches it`);
  yield* startsBins(manifest, root);
}, Effect.scoped);
