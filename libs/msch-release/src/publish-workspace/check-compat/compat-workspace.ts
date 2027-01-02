import { run } from "@r_masseater/node-repo/process";
import { optionalPeerNames, runtimeDependencyNames } from "@r_masseater/pnpm-files";
import { readVersionedPackageJson } from "@r_masseater/pnpm-files/npm";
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

import type { VersionedPackageJson } from "#/publish-workspace/manifest.ts";
import { pack, unpacked } from "#/publish-workspace/pack-package/index.ts";

import { IncompatiblePackage } from "./compat-manifest.ts";
import { nativeTarballs } from "./compat-native.ts";
import type { Outputs } from "./compat-native.ts";

/** @hime5 msch.compat-workspace.workspace */
interface Workspace {
  readonly directory: string;
  readonly manifest: VersionedPackageJson;
}

/**
 * @hime5 msch.compat-workspace.tarballs
 * @internal
 */
export type Tarballs = Readonly<Record<string, string>>;

/**
 * @hime5 msch.compat-workspace.local-package
 * @internal
 */
export interface LocalPackage {
  readonly name: string;
  readonly version: string;
  readonly tarballs: Tarballs;
  readonly required: boolean;
}

const requiredRuntimeDependencyNames = (manifest: VersionedPackageJson): readonly string[] => {
  const optional = new Set(optionalPeerNames(manifest));
  return pipe(
    runtimeDependencyNames(manifest),
    Arr.filter((name) => !optional.has(name)),
  );
};

/** @hime5 msch.compat-workspace.closure-lookup */
interface ClosureLookup {
  readonly known: Readonly<Record<string, Workspace>>;
  readonly namesOf: (manifest: VersionedPackageJson) => readonly string[];
}

const closureOf = (
  lookup: ClosureLookup,
  names: readonly string[],
  seen: readonly Workspace[],
): readonly Workspace[] => {
  const [name, ...rest] = names;
  if (Predicate.isUndefined(name)) {
    return seen;
  }
  const found = Rec.get(lookup.known, name);
  const reached = pipe(
    seen,
    Arr.some((item) => item.manifest.name === name),
  );
  if (Option.isNone(found) || reached) {
    return closureOf(lookup, rest, seen);
  }
  const inner = closureOf(lookup, lookup.namesOf(found.value.manifest), [...seen, found.value]);
  return closureOf(lookup, rest, inner);
};

/** @internal */
export const workspacesBeside = Effect.fn(function* workspacesBeside(directory: string) {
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

/** @hime5 msch.compat-workspace.entry */
type Entry = readonly [string, string];

/** @hime5 msch.compat-workspace.build-args */
const BUILD_ARGS = ["run", "--no-cache", "build"];

const builtTarball = Effect.fn(function* builtTarball(directory: string, outputs: Outputs) {
  if (outputs !== "built") {
    yield* run("vp", BUILD_ARGS, { cwd: directory, show: true });
  }
  return yield* pack(directory);
});

/** @hime5 msch.compat-workspace.member */
interface Member extends Workspace {
  readonly required: boolean;
}

const tarballsOf = Effect.fn(function* tarballsOf(
  { directory, manifest, required }: Member,
  outputs: Outputs,
) {
  const tarball = yield* builtTarball(directory, outputs);
  const natives = yield* nativeTarballs({ directory, manifest, tarball }, outputs);
  const own: readonly Entry[] = [[manifest.name, tarball]];
  return {
    name: manifest.name,
    version: manifest.version,
    tarballs: Rec.fromEntries([...own, ...natives]),
    required,
  } satisfies LocalPackage;
});

/** @internal */
export const compatMembers = Effect.fn(function* compatMembers(
  directory: string,
  manifest: VersionedPackageJson,
) {
  const known = yield* workspacesBeside(directory);
  const root: readonly Workspace[] = [{ directory, manifest }];
  const requiredWorkspaces = closureOf(
    { known, namesOf: requiredRuntimeDependencyNames },
    requiredRuntimeDependencyNames(manifest),
    root,
  );
  const requiredNames = new Set(
    pipe(
      requiredWorkspaces,
      Arr.map((workspace) => workspace.manifest.name),
    ),
  );
  const reached = closureOf(
    { known, namesOf: runtimeDependencyNames },
    runtimeDependencyNames(manifest),
    root,
  );
  return pipe(
    reached,
    Arr.map((workspace): Member => ({
      ...workspace,
      required: requiredNames.has(workspace.manifest.name),
    })),
  );
});

const outputsFor =
  (checked: string, outputs: Outputs) =>
  ({ directory }: Member): Outputs => {
    if (outputs === "released" && directory !== checked) {
      return "fresh";
    }
    return outputs;
  };

/** @internal */
export const workspaceTarballs = Effect.fn(function* workspaceTarballs(
  directory: string,
  manifest: VersionedPackageJson,
  outputs: Outputs,
) {
  const members = yield* compatMembers(directory, manifest);
  const outputsOf = outputsFor(directory, outputs);
  return yield* Effect.forEach(members, (member) => tarballsOf(member, outputsOf(member)), {
    concurrency: 1,
  });
});

/** @internal */
export const packedManifestOf = Effect.fn(function* packedManifestOf(
  local: readonly LocalPackage[],
  manifest: VersionedPackageJson,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const tarball = pipe(
    local,
    Arr.findFirst(({ name }) => name === manifest.name),
    Option.flatMap(({ tarballs }) => Rec.get(tarballs, manifest.name)),
  );
  const file = yield* Effect.fromOption(tarball).pipe(
    Effect.mapError(() =>
      IncompatiblePackage.make({ message: `${manifest.name} has no packed tarball to read` }),
    ),
  );
  const temporary = yield* fileSystem.makeTempDirectoryScoped();
  const root = yield* unpacked(file, temporary);
  return yield* readVersionedPackageJson(root);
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

/** @internal */
export const standaloneTarballsFor =
  (declared: Readonly<Record<string, string>>) =>
  (local: readonly LocalPackage[]): Tarballs =>
    pipe(
      local,
      Arr.filter((pkg) => pkg.required && meetsPeer(declared)(pkg)),
      Arr.flatMap(({ tarballs }) => Rec.toEntries(tarballs)),
      Rec.fromEntries,
    );
