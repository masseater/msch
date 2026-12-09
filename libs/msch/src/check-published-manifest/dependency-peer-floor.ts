import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";
import semver from "semver";

import type { PublishedFile } from "#/package/index.ts";
import { problemAtIndex } from "#/text-position.ts";

import { quotedNameIndex } from "./private-dependency.ts";

/** @hime5 msch.dependency-peer-floor.rule */
const RULE: RuleName = "dependency-peer-floor";

/** @hime5 msch.dependency-peer-floor.node-modules */
const NODE_MODULES = "node_modules";

/** @hime5 msch.dependency-peer-floor.peers */
type Peers = Readonly<Record<string, string>>;

/**
 * @hime5 msch.dependency-peer-floor.requirement
 * @internal
 */
export interface Requirement {
  readonly listed: string;
  readonly via: Option.Option<string>;
  readonly peer: string;
  readonly needs: string;
}

/** @hime5 msch.dependency-peer-floor.mismatch */
interface Mismatch extends Requirement {
  readonly accepts: string;
}

const namesOf = (section: Readonly<Record<string, string>> | undefined): readonly string[] =>
  pipe(
    Option.fromUndefinedOr(section),
    Option.map(Rec.keys),
    Option.getOrElse((): readonly string[] => []),
  );

const isOptional = (manifest: PackageJson, peer: string): boolean =>
  pipe(
    Option.fromUndefinedOr(manifest.peerDependenciesMeta),
    Option.flatMap(Rec.get(peer)),
    Option.exists((meta) => meta.optional === true),
  );

const requiredPeersOf = (manifest: PackageJson): Peers =>
  pipe(
    Option.fromUndefinedOr(manifest.peerDependencies),
    Option.getOrElse((): Peers => ({})),
    Rec.filter((_range, peer) => !isOptional(manifest, peer)),
  );

const firstManifest = Effect.fn("firstManifest")(function* firstManifest(
  directories: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const texts = yield* Effect.forEach(
    directories,
    (directory) => files.readFile(files.join(directory, PACKAGE_JSON_FILE)),
    { concurrency: 1 },
  );
  return pipe(Arr.getSomes(texts), Arr.head, Option.flatMap(decodePackageJson));
});

const nearDirectories = Effect.fn("nearDirectories")(function* nearDirectories(
  listedDirectory: string,
  listed: string,
  name: string,
) {
  const files = yield* RepositoryFiles;
  const real = yield* files.realPath(listedDirectory);
  const up = pipe(
    Str.split(listed, "/"),
    Arr.map(() => ".."),
  );
  const store = files.resolve(real, ...up);
  return [files.join(real, NODE_MODULES, name), files.join(store, name)];
});

const requirementsFrom = (
  manifest: Option.Option<PackageJson>,
  listed: string,
  via: Option.Option<string>,
): readonly Requirement[] =>
  pipe(
    manifest,
    Option.map(requiredPeersOf),
    Option.map(Rec.toEntries),
    Option.getOrElse((): readonly (readonly [string, string])[] => []),
    Arr.map(([peer, needs]): Requirement => ({ listed, via, peer, needs })),
  );

const transitiveRequirements = Effect.fn("transitiveRequirements")(function* transitive(
  directory: string,
  listed: string,
  skipped: ReadonlySet<string>,
) {
  const files = yield* RepositoryFiles;
  const listedDirectory = files.join(directory, NODE_MODULES, listed);
  const manifest = yield* firstManifest([listedDirectory]);
  const peers = pipe(
    manifest,
    Option.map(requiredPeersOf),
    Option.map(Rec.keys),
    Option.getOrElse((): readonly string[] => []),
    Arr.filter((peer) => !skipped.has(peer)),
  );
  const nested = yield* Effect.forEach(
    peers,
    (peer) =>
      nearDirectories(listedDirectory, listed, peer).pipe(
        Effect.flatMap(firstManifest),
        Effect.map((found) => requirementsFrom(found, listed, Option.some(peer))),
      ),
    { concurrency: 1 },
  );
  return { manifest, nested: Arr.flatten(nested) };
});

const requirementsOf = Effect.fn("requirementsOf")(function* requirementsOf(
  found: Pick<PublishedFile, "entry" | "manifest">,
) {
  const files = yield* RepositoryFiles;
  const directory = files.dirname(found.entry.file);
  const dependencies = namesOf(found.manifest.dependencies);
  const peers = namesOf(found.manifest.peerDependencies);
  const skipped = new Set([...dependencies, ...peers]);
  const direct = (name: string, manifest: Option.Option<PackageJson>): readonly Requirement[] =>
    requirementsFrom(
      pipe(
        manifest,
        Option.filter(() => Arr.contains(dependencies, name)),
      ),
      name,
      Option.none(),
    );
  const listed = yield* Effect.forEach(
    [...dependencies, ...peers],
    (name) =>
      transitiveRequirements(directory, name, skipped).pipe(
        Effect.map(({ manifest, nested }) => [...direct(name, manifest), ...nested]),
      ),
    { concurrency: 1 },
  );
  return [found.entry.file, Arr.flatten(listed)] as const;
});

/** @internal */
export const installedPeersOf = Effect.fn("installedPeersOf")(function* installedPeersOf(
  found: readonly Pick<PublishedFile, "entry" | "manifest">[],
) {
  const entries = yield* Effect.forEach(found, requirementsOf, { concurrency: 4 });
  return new Map(entries);
});

const acceptsFloor = (needs: string, accepts: string): boolean =>
  pipe(
    Option.fromNullishOr(semver.minVersion(accepts)),
    Option.match({
      onNone: () => true,
      onSome: (floor) => semver.validRange(needs) === null || semver.satisfies(floor, needs),
    }),
  );

const mismatchOf =
  (own: Peers) =>
  (requirement: Requirement): readonly Mismatch[] =>
    pipe(
      Rec.get(own, requirement.peer),
      Option.filter((accepts) => !acceptsFloor(requirement.needs, accepts)),
      Option.map((accepts): Mismatch => ({ ...requirement, accepts })),
      Option.toArray,
    );

const messageFor = ({ listed, via, peer, needs, accepts }: Mismatch): string =>
  Option.match(via, {
    onNone: () =>
      `lists "${listed}" in dependencies, and it needs ${peer}@${needs} while this package accepts ${peer}@${accepts}. A consumer on an older ${peer} gets a newer "${listed}" nested under this package, where the packages that import it cannot reach it. Move "${listed}" to peerDependencies with the range this package gives ${peer} and keep it in devDependencies.`,
    onSome: (required) =>
      `lists "${listed}", which needs the peer "${required}", and "${required}" needs ${peer}@${needs} while this package accepts ${peer}@${accepts}. npm installs the newest "${required}" for a consumer on an older ${peer} and fails to resolve the tree. Add "${required}" to peerDependencies with the range this package gives ${peer} and keep it in devDependencies.`,
  });

const ownPeers = ({ manifest }: PublishedFile): Peers => requiredPeersOf(manifest);

/** @internal */
export const dependencyPeerFloorProblems =
  (installed: ReadonlyMap<string, readonly Requirement[]>) =>
  (found: PublishedFile): readonly Problem[] => {
    const mismatches = mismatchOf(ownPeers(found));
    return pipe(
      Option.fromUndefinedOr(installed.get(found.entry.file)),
      Option.getOrElse((): readonly Requirement[] => []),
      Arr.flatMap(mismatches),
      Arr.map((mismatch) =>
        problemAtIndex(RULE)(found.entry.file, found.source)(
          quotedNameIndex(found.source)(mismatch.listed),
          messageFor(mismatch),
        ),
      ),
    );
  };
