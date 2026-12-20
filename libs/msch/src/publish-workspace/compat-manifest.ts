import { ROOT_SUBPATH, exportEntriesOf, importSpecifierOf } from "@r_masseater/node-repo/kestrion";
import type { VersionedPackageJson } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import type { PackageJsonFields } from "@r_masseater/node-repo/kestrion/npm";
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

/** @hime5 msch.compat-manifest.unversioned */
const UNVERSIONED = "0.0.0";

/** @hime5 msch.compat-manifest.vite */
const VITE = "vite";

/**
 * @hime5 msch.compat-manifest.vite-plus
 * @internal
 */
export const VITE_PLUS = "vite-plus";

/** @hime5 msch.compat-manifest.module-extensions */
const MODULE_EXTENSIONS = [".js", ".mjs", ".cjs"];

const taggedError = Schema.TaggedError;

/** @internal */
export class IncompatiblePackage extends taggedError<
  IncompatiblePackage,
  { readonly brand: unique symbol }
>()("IncompatiblePackage", { message: Schema.String }) {}

/**
 * @hime5 msch.compat-manifest.compat-case
 * @internal
 */
export interface CompatCase {
  readonly label: "floor" | "latest" | "npx";
  readonly node: string;
  readonly peers: Readonly<Record<string, string>>;
}

/**
 * @hime5 msch.compat-manifest.smoke-targets
 * @internal
 */
export interface SmokeTargets {
  readonly imports: readonly string[];
  readonly bins: readonly string[];
}

/** @hime5 msch.compat-manifest.pair */
type Pair = readonly [string, string];

const lowestOf = (range: string): Option.Option<string> =>
  pipe(
    Option.fromNullishOr(semver.validRange(range)),
    Option.flatMap(() => Option.fromNullishOr(semver.minVersion(range))),
    Option.map(({ version }) => version),
  );

const floorOf = (version: string): string => {
  if (semver.prerelease(version) !== null) {
    return version;
  }
  return `~${String(semver.major(version))}.${String(semver.minor(version))}.0`;
};

const peerFloorOf = (version: string): string => {
  if (semver.prerelease(version) !== null) {
    return version;
  }
  return `~${version}`;
};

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

const floorPeers = (peers: Readonly<Record<string, string>>): Readonly<Record<string, string>> =>
  pipe(Rec.toEntries(peers), Arr.flatMap(pinnedPeer), Rec.fromEntries);

const nodeFloorOf = (manifest: VersionedPackageJson): Option.Option<string> =>
  pipe(
    Option.fromUndefinedOr(manifest.engines),
    Option.flatMap(({ node }) => Option.fromUndefinedOr(node)),
    Option.flatMap(lowestOf),
  );

const withoutViteOfVitePlus = (
  peers: Readonly<Record<string, string>>,
): Readonly<Record<string, string>> => {
  if (Rec.has(peers, VITE_PLUS)) {
    return Rec.remove(peers, VITE);
  }
  return peers;
};

/** @internal */
export const viteAliasOf = (vitePlusManifest: string): Option.Option<string> =>
  pipe(
    decodePackageJson(vitePlusManifest),
    Option.flatMapNullishOr(({ dependencies }) => dependencies),
    Option.flatMap(Rec.get(VITE)),
    Option.map((spec) => `${VITE}@${spec}`),
  );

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

const exportedSubpaths = (exports: Readonly<Record<string, unknown>>): readonly string[] =>
  pipe(
    exportEntriesOf(exports),
    Arr.filter(([, target]) => loadsAModule(target)),
    Arr.map(([subpath]) => subpath),
  );

const subpathsOf = foldExports<readonly string[]>({
  string: () => [ROOT_SUBPATH],
  array: () => [ROOT_SUBPATH],
  object: exportedSubpaths,
  other: () => [],
});

const binFilesOf = (bin: VersionedPackageJson["bin"]): readonly string[] => {
  if (Predicate.isUndefined(bin)) {
    return [];
  }
  if (Predicate.isString(bin)) {
    return [bin];
  }
  return Rec.values(bin);
};

/** @internal */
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

const casesOf = (manifest: VersionedPackageJson, floor: string): readonly CompatCase[] => {
  const declared = withoutViteOfVitePlus(manifest.peerDependencies ?? {});
  const latest = `^${String(semver.major(floor))}`;
  const installed: readonly CompatCase[] = [
    { label: "floor", node: floorOf(floor), peers: floorPeers(declared) },
    { label: "latest", node: latest, peers: declared },
  ];
  if (Arr.isReadonlyArrayEmpty(smokeTargetsOf(manifest).bins)) {
    return installed;
  }
  return [...installed, { label: "npx", node: latest, peers: {} }];
};

/** @internal */
export const compatCasesOf = (manifest: VersionedPackageJson): readonly CompatCase[] =>
  pipe(
    nodeFloorOf(manifest),
    Option.match({
      onNone: (): readonly CompatCase[] => [],
      onSome: (floor): readonly CompatCase[] => casesOf(manifest, floor),
    }),
  );

/**
 * @hime5 msch.compat-manifest.consumer-spec
 * @internal
 */
export interface ConsumerSpec {
  readonly name: string;
  readonly label: CompatCase["label"];
  readonly peers: Readonly<Record<string, string>>;
  readonly tarballs: Readonly<Record<string, string>>;
}

/** @internal */
export const consumerFieldsOf = ({
  name,
  label,
  peers,
  tarballs,
}: ConsumerSpec): PackageJsonFields => {
  if (label === "npx") {
    const own = Option.match(Rec.get(tarballs, name), {
      onNone: (): Readonly<Record<string, string>> => ({}),
      onSome: (file): Readonly<Record<string, string>> => ({ [name]: `file:${file}` }),
    });
    const siblings = pipe(
      tarballs,
      Rec.filter((_file, key) => key !== name),
      Rec.map((file) => `file:${file}`),
    );
    if (Rec.isEmptyRecord(siblings)) {
      return { private: true, type: "module", dependencies: own };
    }
    return { private: true, type: "module", dependencies: own, overrides: siblings };
  }
  return {
    private: true,
    type: "module",
    dependencies: {
      ...peers,
      ...pipe(
        tarballs,
        Rec.map((file) => `file:${file}`),
      ),
    },
    overrides: Rec.fromIterableWith([...Rec.keys(peers), ...Rec.keys(tarballs)], (dependency) => [
      dependency,
      `$${dependency}`,
    ]),
  };
};
