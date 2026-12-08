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

/** Sibling workspace directory with its manifest. */
interface Workspace {
  readonly directory: string;
  readonly manifest: VersionedPackageJson;
}

/**
 * Packed tarball files, by package name.
 * @internal
 */
export type Tarballs = Readonly<Record<string, string>>;

/**
 * Locally built package with its version and the tarballs of it and its native parts.
 * @internal
 */
export interface LocalPackage {
  readonly name: string;
  readonly version: string;
  readonly tarballs: Tarballs;
}

/** Collects a workspace and every sibling it reaches through runtime dependencies. */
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

/**
 * Reads every sibling workspace next to a directory, by package name.
 * @internal
 */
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

/** Package name paired with its tarball path. */
type Entry = readonly [string, string];

/** Builds a workspace and packs it into a tarball. */
const builtTarball = Effect.fn("compat.pack")(function* builtTarball(directory: string) {
  yield* mustSucceed({ command: "vp", args: ["run", "build"], cwd: directory });
  return yield* pack(directory);
});

/** Builds and packs a workspace and its native packages. */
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

/**
 * Builds and packs a workspace together with the sibling workspaces it depends on at runtime.
 * @internal
 */
export const workspaceTarballs = Effect.fn("compat.local")(function* workspaceTarballs(
  directory: string,
  manifest: VersionedPackageJson,
) {
  const known = yield* workspacesBeside(directory);
  const reached = closureOf(known, runtimeDependencyNames(manifest), [{ directory, manifest }]);
  return yield* Effect.forEach(reached, tarballsOf, { concurrency: 1 });
});

/**
 * Tells whether a local package's version satisfies the range a compatibility case pins for it, so
 * a pinned older peer is installed from npm instead.
 */
const meetsPeer =
  (peers: Readonly<Record<string, string>>) =>
  ({ name, version }: LocalPackage): boolean =>
    Option.match(Rec.get(peers, name), {
      onNone: () => true,
      onSome: (range) => semver.validRange(range) === null || semver.satisfies(version, range),
    });

/**
 * Tarballs of the local packages that fit a case's peer ranges, merged by package name.
 * @internal
 */
export const tarballsFor =
  (peers: Readonly<Record<string, string>>) =>
  (local: readonly LocalPackage[]): Tarballs =>
    pipe(
      local,
      Arr.filter(meetsPeer(peers)),
      Arr.flatMap(({ tarballs }) => Rec.toEntries(tarballs)),
      Rec.fromEntries,
    );
