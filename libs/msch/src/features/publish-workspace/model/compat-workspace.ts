import { mustSucceed } from "@r_masseater/node-repo/github-workflow";
import { runtimeDependencyNames } from "@r_masseater/node-repo/kestrion";
import type { VersionedPackageJson } from "@r_masseater/node-repo/kestrion";
import { readVersionedPackageJson } from "@r_masseater/node-repo/kestrion/npm";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Path,
  Predicate,
  Record as Rec,
  pipe,
} from "effect";
import semver from "semver";

import { nativeTarballs } from "./compat-native.ts";
import { pack } from "./pack.ts";

interface Workspace {
  readonly directory: string;
  readonly manifest: VersionedPackageJson;
}

/** @internal */
export type Tarballs = Readonly<Record<string, string>>;

/** @internal */
export interface LocalPackage {
  readonly name: string;
  readonly version: string;
  readonly tarballs: Tarballs;
}

const closureOf = (
  known: Readonly<Record<string, Workspace>>,
  names: readonly string[],
  seen: readonly Workspace[],
): readonly Workspace[] => {
  const [name, ...rest] = names;
  if (Predicate.isUndefined(name)) {
    return seen;
  }
  const found = Rec.get(known, name);
  const reached = pipe(
    seen,
    Arr.some((item) => item.manifest.name === name),
  );
  if (Option.isNone(found) || reached) {
    return closureOf(known, rest, seen);
  }
  const inner = closureOf(known, runtimeDependencyNames(found.value.manifest), [
    ...seen,
    found.value,
  ]);
  return closureOf(known, rest, inner);
};

/** @internal */
export const workspacesBeside = Effect.fn("compat.workspaces")(function* workspacesBeside(
  directory: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const parent = path.dirname(path.resolve(directory));
  const entries = yield* fileSystem.readDirectory(parent);
  const found = yield* Effect.forEach(
    entries,
    (entry) =>
      readVersionedPackageJson(path.join(parent, entry)).pipe(
        Effect.map((manifest): readonly Workspace[] => [
          { directory: path.join(parent, entry), manifest },
        ]),
        Effect.orElseSucceed((): readonly Workspace[] => []),
      ),
    { concurrency: 1 },
  );
  return pipe(
    Arr.flatten(found),
    Arr.map((workspace): readonly [string, Workspace] => [workspace.manifest.name, workspace]),
    Rec.fromEntries,
  );
});

type Entry = readonly [string, string];

/** @hime5 msch.compat-workspace.build-args Arguments of the build that compat runs without the task cache, so that the cached compat task records every file the build reads, and because a vp run started inside a cached task cannot start a cached task of its own. */
const BUILD_ARGS = ["run", "--no-cache", "build"];

const builtTarball = Effect.fn("compat.pack")(function* builtTarball(directory: string) {
  yield* mustSucceed({ command: "vp", args: BUILD_ARGS, cwd: directory });
  return yield* pack(directory);
});

const tarballsOf = Effect.fn("compat.tarballs")(function* tarballsOf({
  directory,
  manifest,
}: Workspace) {
  const tarball = yield* builtTarball(directory);
  const natives = yield* nativeTarballs(directory, manifest);
  const own: readonly Entry[] = [[manifest.name, tarball]];
  return {
    name: manifest.name,
    version: manifest.version,
    tarballs: Rec.fromEntries([...own, ...natives]),
  } satisfies LocalPackage;
});

/** @internal */
export const workspaceTarballs = Effect.fn("compat.local")(function* workspaceTarballs(
  directory: string,
  manifest: VersionedPackageJson,
) {
  const known = yield* workspacesBeside(directory);
  const reached = closureOf(known, runtimeDependencyNames(manifest), [{ directory, manifest }]);
  return yield* Effect.forEach(reached, tarballsOf, { concurrency: 1 });
});

const meetsPeer =
  (peers: Readonly<Record<string, string>>) =>
  ({ name, version }: LocalPackage): boolean =>
    Option.match(Rec.get(peers, name), {
      onNone: () => true,
      onSome: (range) => semver.validRange(range) === null || semver.satisfies(version, range),
    });

/** @internal */
export const tarballsFor =
  (peers: Readonly<Record<string, string>>) =>
  (local: readonly LocalPackage[]): Tarballs =>
    pipe(
      local,
      Arr.filter(meetsPeer(peers)),
      Arr.flatMap(({ tarballs }) => Rec.toEntries(tarballs)),
      Rec.fromEntries,
    );
