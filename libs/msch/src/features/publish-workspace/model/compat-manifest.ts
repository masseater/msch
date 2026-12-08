import { ROOT_SUBPATH, exportEntriesOf, importSpecifierOf } from "@r_masseater/node-repo/kestrion";
import type { VersionedPackageJson } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import {
  Array as Arr,
  Option,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import semver from "semver";

import { exportTargetsOf, foldExports } from "./export-targets.ts";

/**
 * Lowest version of an open peer range, kept as written because pinning it would test nothing
 * useful.
 * @hime5 msch.compat-manifest.unversioned
 */
const UNVERSIONED = "0.0.0";

/**
 * Package name of Vite, dropped from the peers when Vite+ supplies it and used to read Vite+'s own
 * Vite alias.
 * @hime5 msch.compat-manifest.vite
 */
const VITE = "vite";

/**
 * Package name of Vite+, whose presence among the peers means Vite is installed through it.
 * @internal
 * @hime5 msch.compat-manifest.vite-plus
 */
export const VITE_PLUS = "vite-plus";

/**
 * File endings of JavaScript modules a published export can load.
 * @hime5 msch.compat-manifest.module-extensions
 */
const MODULE_EXTENSIONS = [".js", ".mjs", ".cjs"];

/**
 * Local alias of the Schema constructor for errors that carry a tag, used to declare the
 * incompatible package failure.
 */
const taggedError = Schema.TaggedError;

/** @internal */
export class IncompatiblePackage extends taggedError<
  IncompatiblePackage,
  { readonly brand: unique symbol }
>()("IncompatiblePackage", { message: Schema.String }) {}

/**
 * One environment a published package is smoke-tested in: a label, a Node.js range and the peer
 * versions to install.
 * @internal
 */
export interface CompatCase {
  readonly label: "floor" | "latest" | "npx";
  readonly node: string;
  readonly peers: Readonly<Record<string, string>>;
}

/**
 * What a smoke test exercises in an installed package: the specifiers to import and the bin files
 * to run.
 * @internal
 */
export interface SmokeTargets {
  readonly imports: readonly string[];
  readonly bins: readonly string[];
}

/** A package name with a version or range. */
type Pair = readonly [string, string];

/** Finds the lowest version a semver range allows, if the range is valid. */
const lowestOf = (range: string): Option.Option<string> =>
  pipe(
    Option.fromNullishOr(semver.validRange(range)),
    Option.flatMap(() => Option.fromNullishOr(semver.minVersion(range))),
    Option.map(({ version }) => version),
  );

/** Range of Node.js patch releases at the oldest supported minor, keeping prereleases exact. */
const floorOf = (version: string): string => {
  if (semver.prerelease(version) !== null) {
    return version;
  }
  return `~${String(semver.major(version))}.${String(semver.minor(version))}.0`;
};

/** Range of patch releases from a peer's lowest allowed version, keeping prereleases exact. */
const peerFloorOf = (version: string): string => {
  if (semver.prerelease(version) !== null) {
    return version;
  }
  return `~${version}`;
};

/** Narrows a peer's range to its lowest allowed release, dropping peers whose range is invalid. */
const pinnedPeer = ([name, range]: Pair): readonly Pair[] =>
  Option.match(lowestOf(range), {
    onNone: (): readonly Pair[] => [],
    onSome: (version): readonly Pair[] => {
      if (version === UNVERSIONED) {
        return [[name, range]];
      }
      return [[name, peerFloorOf(version)]];
    },
  });

/** Narrows every declared peer to its lowest allowed release for the oldest-supported test case. */
const floorPeers = (peers: Readonly<Record<string, string>>): Readonly<Record<string, string>> =>
  pipe(Rec.toEntries(peers), Arr.flatMap(pinnedPeer), Rec.fromEntries);

/** Finds the oldest Node.js version a package's engines field allows. */
const nodeFloorOf = (manifest: VersionedPackageJson): Option.Option<string> =>
  pipe(
    Option.fromUndefinedOr(manifest.engines),
    Option.flatMap(({ node }) => Option.fromUndefinedOr(node)),
    Option.flatMap(lowestOf),
  );

/** Drops Vite from the peers when Vite+ is a peer, since Vite+ brings its own Vite. */
const withoutViteOfVitePlus = (
  peers: Readonly<Record<string, string>>,
): Readonly<Record<string, string>> => {
  if (Rec.has(peers, VITE_PLUS)) {
    return Rec.remove(peers, VITE);
  }
  return peers;
};

/**
 * Reads the npm alias Vite+ installs Vite under, so a test environment can provide the same Vite.
 * @internal
 */
export const viteAliasOf = (vitePlusManifest: string): Option.Option<string> =>
  pipe(
    decodePackageJson(vitePlusManifest),
    Option.flatMapNullishOr(({ dependencies }) => dependencies),
    Option.flatMap(Rec.get(VITE)),
    Option.map((spec) => `${VITE}@${spec}`),
  );

/**
 * Builds the oldest-supported, latest and peerless test environments from the Node.js floor and
 * peers.
 */
const casesOf = (manifest: VersionedPackageJson, floor: string): readonly CompatCase[] => {
  const declared = withoutViteOfVitePlus(manifest.peerDependencies ?? {});
  const latest = `^${String(semver.major(floor))}`;
  return [
    { label: "floor", node: floorOf(floor), peers: floorPeers(declared) },
    { label: "latest", node: latest, peers: declared },
    { label: "npx", node: latest, peers: {} },
  ];
};

/**
 * Lists the environments a package is smoke-tested in, or none when it states no Node.js engine.
 * @internal
 */
export const compatCasesOf = (manifest: VersionedPackageJson): readonly CompatCase[] =>
  pipe(
    nodeFloorOf(manifest),
    Option.match({
      onNone: (): readonly CompatCase[] => [],
      onSome: (floor): readonly CompatCase[] => casesOf(manifest, floor),
    }),
  );

/** Tells whether an export target resolves to a JavaScript module file. */
const loadsAModule = (target: unknown): boolean =>
  pipe(
    exportTargetsOf(target),
    Arr.some((file) =>
      pipe(
        MODULE_EXTENSIONS,
        Arr.some((extension) => Str.endsWith(extension)(file)),
      ),
    ),
  );

/** Lists the subpaths of an exports map that resolve to a loadable module. */
const exportedSubpaths = (exports: Readonly<Record<string, unknown>>): readonly string[] =>
  pipe(
    exportEntriesOf(exports),
    Arr.filter(([, target]) => loadsAModule(target)),
    Arr.map(([subpath]) => subpath),
  );

/** Lists the subpaths an exports field publishes, whatever form the field takes. */
const subpathsOf = foldExports<readonly string[]>({
  string: () => [ROOT_SUBPATH],
  array: () => [ROOT_SUBPATH],
  object: exportedSubpaths,
  other: () => [],
});

/** Lists the executable files a bin field declares, whatever form the field takes. */
const binFilesOf = (bin: VersionedPackageJson["bin"]): readonly string[] => {
  if (Predicate.isUndefined(bin)) {
    return [];
  }
  if (Predicate.isString(bin)) {
    return [bin];
  }
  return Rec.values(bin);
};

/**
 * Lists the imports and bin files a smoke test must exercise, preferring what the publish config
 * overrides.
 * @internal
 */
export const smokeTargetsOf = (manifest: VersionedPackageJson): SmokeTargets => {
  const published = Option.fromUndefinedOr(manifest.publishConfig);
  const exports = pipe(
    published,
    Option.flatMap(({ exports: own }) => Option.fromUndefinedOr(own)),
    Option.getOrElse(() => manifest.exports),
  );
  const bin = pipe(
    published,
    Option.flatMap(({ bin: own }) => Option.fromUndefinedOr(own)),
    Option.getOrElse(() => manifest.bin),
  );
  return {
    imports: pipe(
      subpathsOf(exports),
      Arr.map((subpath) => importSpecifierOf(manifest.name, subpath)),
    ),
    bins: binFilesOf(bin),
  };
};
