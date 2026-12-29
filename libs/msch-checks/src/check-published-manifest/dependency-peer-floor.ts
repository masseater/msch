import { NODE_MODULES_DIRECTORY } from "@r_masseater/glossary";
import type { scanPublishedManifests } from "@r_masseater/msch-workspace/package";
import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import type { optionalPeerNames } from "@r_masseater/pnpm-files";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, pipe } from "effect";
import semver from "semver";

import {
  nearDirectories,
  requiredPeersOf,
  resolveInstalled,
  siblingsMapOf,
} from "./installed-manifests.ts";
import type { Peers, PublishedEntry } from "./installed-manifests.ts";
import { quotedNameIndex } from "./private-dependency.ts";

type PublishedFile = Parameters<Parameters<typeof scanPublishedManifests>[1]>[0];

type PackageJson = Parameters<typeof optionalPeerNames>[0];
type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.dependency-peer-floor.rule */
const RULE: RuleName = "dependency-peer-floor";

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

/**
 * @hime5 msch.dependency-peer-floor.mismatch
 * @internal
 */
export interface Mismatch extends Requirement {
  readonly accepts: string;
}

/** @internal */
export const namesOf = (section: Readonly<Record<string, string>> | undefined): readonly string[] =>
  pipe(
    Option.fromUndefinedOr(section),
    Option.map(Rec.keys),
    Option.getOrElse((): readonly string[] => []),
  );

/** @internal */
export const requirementsFrom = (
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

/** @hime5 msch.dependency-peer-floor.transitive-input */
interface TransitiveInput {
  readonly directory: string;
  readonly listed: string;
  readonly skipped: ReadonlySet<string>;
  readonly siblings: ReadonlyMap<string, PublishedEntry>;
}

const transitiveRequirements = Effect.fn(function* transitive({
  directory,
  listed,
  skipped,
  siblings,
}: TransitiveInput) {
  const files = yield* RepositoryFiles;
  const listedDirectory = files.join(directory, NODE_MODULES_DIRECTORY, listed);
  const resolved = yield* resolveInstalled(listed, [listedDirectory], siblings);
  const manifest = pipe(
    resolved,
    Option.map(({ manifest: held }) => held),
  );
  const resolvedDirectory = Option.match(resolved, {
    onNone: () => listedDirectory,
    onSome: ({ directory: own }) => own,
  });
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
      nearDirectories(resolvedDirectory, listed, peer).pipe(
        Effect.flatMap((near) =>
          resolveInstalled(
            peer,
            [files.join(directory, NODE_MODULES_DIRECTORY, peer), ...near],
            siblings,
          ),
        ),
        Effect.map((found) =>
          requirementsFrom(
            pipe(
              found,
              Option.map(({ manifest: held }) => held),
            ),
            listed,
            Option.some(peer),
          ),
        ),
      ),
    { concurrency: 1 },
  );
  return { manifest, nested: Arr.flatten(nested) };
});

const requirementsOf = Effect.fn(function* requirementsOf(
  found: PublishedEntry,
  siblings: ReadonlyMap<string, PublishedEntry>,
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
      transitiveRequirements({ directory, listed: name, skipped, siblings }).pipe(
        Effect.map(({ manifest, nested }) => [...direct(name, manifest), ...nested]),
      ),
    { concurrency: 1 },
  );
  return [found.entry.file, Arr.flatten(listed)] as const;
});

/** @internal */
export const installedPeersOf = Effect.fn(function* installedPeersOf(
  found: readonly PublishedEntry[],
) {
  const siblings = siblingsMapOf(found);
  const entries = yield* Effect.forEach(found, (item) => requirementsOf(item, siblings), {
    concurrency: 4,
  });
  return new Map(entries);
});

const acceptsFloor = (needs: string, accepts: string): boolean => {
  if (semver.validRange(accepts) === null || semver.validRange(needs) === null) {
    return true;
  }
  return pipe(
    Option.fromNullishOr(semver.minVersion(accepts)),
    Option.match({
      onNone: () => true,
      onSome: (floor) => semver.satisfies(floor, needs),
    }),
  );
};

/** @internal */
export const mismatchesOf =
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

/** @internal */
export const peerFloorProblems = (
  { entry, source }: PublishedFile,
  mismatches: readonly Mismatch[],
  message: (mismatch: Mismatch) => string,
): readonly Problem[] =>
  pipe(
    mismatches,
    Arr.map((mismatch) =>
      problemAtIndex(RULE)(entry.file, source)(
        quotedNameIndex(source)(mismatch.listed),
        message(mismatch),
      ),
    ),
  );

const ownPeers = ({ manifest }: PublishedFile): Peers => requiredPeersOf(manifest);

/** @internal */
export const dependencyPeerFloorProblems =
  (installed: ReadonlyMap<string, readonly Requirement[]>) =>
  (found: PublishedFile): readonly Problem[] => {
    const newer = mismatchesOf(ownPeers(found));
    const mismatches = pipe(
      Option.fromUndefinedOr(installed.get(found.entry.file)),
      Option.getOrElse((): readonly Requirement[] => []),
      Arr.flatMap(newer),
    );
    return peerFloorProblems(found, mismatches, messageFor);
  };
