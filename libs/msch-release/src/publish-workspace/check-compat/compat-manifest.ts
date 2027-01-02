import { SCRIPT_EXTENSION } from "@r_masseater/glossary";
import { publicEntriesOf } from "@r_masseater/pnpm-files";
import { decodePackageJson } from "@r_masseater/pnpm-files/npm";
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

import type { VersionedPackageJson } from "#/publish-workspace/manifest.ts";

type PublicEntry = ReturnType<typeof publicEntriesOf>[number];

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
const MODULE_EXTENSIONS: readonly string[] = [
  SCRIPT_EXTENSION.js,
  SCRIPT_EXTENSION.mjs,
  SCRIPT_EXTENSION.cjs,
];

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

/** @hime5 msch.compat-manifest.peer-range */
type PeerRange = readonly [string, string];

const lowestOf = (range: string): Option.Option<string> =>
  pipe(
    Option.fromNullishOr(semver.validRange(range)),
    Option.flatMap(() => Option.fromNullishOr(semver.minVersion(range))),
    Option.map(({ version }) => version),
  );

const unlessPrerelease =
  (rangeOf: (version: string) => string) =>
  (version: string): string => {
    if (semver.prerelease(version) !== null) {
      return version;
    }
    return rangeOf(version);
  };

const floorOf = unlessPrerelease(
  (version) => `~${String(semver.major(version))}.${String(semver.minor(version))}.0`,
);

const peerFloorOf = unlessPrerelease((version) => `~${version}`);

const pinnedPeer = ([name, range]: PeerRange): readonly PeerRange[] =>
  Option.match(lowestOf(range), {
    onNone: (): readonly PeerRange[] => [],
    onSome: (version): readonly PeerRange[] => {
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
export const viteOfVitePlus = (vitePlusManifest: string): Option.Option<string> =>
  pipe(
    decodePackageJson(vitePlusManifest),
    Option.flatMapNullishOr(({ dependencies }) => dependencies),
    Option.flatMap(Rec.get(VITE)),
  );

const loadsAModule = ({ targets }: PublicEntry): boolean =>
  pipe(
    targets,
    Arr.some(({ file }) =>
      pipe(
        MODULE_EXTENSIONS,
        Arr.some((extension) => Str.endsWith(extension)(file)),
      ),
    ),
  );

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
      publicEntriesOf({ name: manifest.name, exports }),
      Arr.filter(loadsAModule),
      Arr.map(({ specifier }) => specifier),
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
export interface ConsumerSpec extends CompatCase {
  readonly name: string;
  readonly tarballs: Readonly<Record<string, string>>;
}

/**
 * @hime5 msch.compat-manifest.consumer
 * @internal
 */
export interface Consumer {
  readonly dependencies: Readonly<Record<string, string>>;
  readonly overrides: Readonly<Record<string, string>>;
}

/** @internal */
export const consumerOf = ({ name, label, node, peers, tarballs }: ConsumerSpec): Consumer => {
  const runtime = { node: `runtime:${node}` };
  const files = pipe(
    tarballs,
    Rec.map((file) => `file:${file}`),
  );
  if (label === "npx") {
    const own = pipe(
      files,
      Rec.filter((_file, key) => key === name),
    );
    return { dependencies: { ...own, ...runtime }, overrides: Rec.remove(files, name) };
  }
  const installed = { ...peers, ...files };
  return { dependencies: { ...installed, ...runtime }, overrides: installed };
};
