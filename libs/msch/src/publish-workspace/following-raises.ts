import { RUNTIME_SECTIONS } from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import { PackageJsonUnreadable, decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";
import { HttpClient } from "effect/http";
import semver from "semver";

import { NODE_MODULES, firstInstalled, sameScope } from "#/check-published-manifest/index.ts";
import { PUBLIC_REGISTRY } from "#/registries.ts";

import { nextVersion } from "./bump.ts";
import type { Bump } from "./bump.ts";
import { ownRaisesAt, raiseFor } from "./release-changes.ts";
import type { Followed, Package, Raise } from "./release-changes.ts";

/** @hime5 msch.following-raises.bump */
const FOLLOWING_BUMP: Bump = "patch";

/** @hime5 msch.following-raises.lookup-concurrency */
const LOOKUP_CONCURRENCY = 4;

/**
 * @hime5 msch.following-raises.shipped
 * @internal
 */
export interface Shipped {
  readonly pack: Package;
  readonly pins: Readonly<Record<string, string>>;
  readonly installed: Readonly<Record<string, string>>;
}

const isPinned =
  (pack: Package) =>
  (name: string): boolean =>
    Arr.contains(pack.requires, name) || sameScope(pack.name, name);

const pinsIn = (pack: Package, manifest: PackageJson): Readonly<Record<string, string>> =>
  pipe(
    RUNTIME_SECTIONS,
    Arr.flatMap((section) => Rec.toEntries(manifest[section] ?? {})),
    Arr.filter(([name]) => isPinned(pack)(name)),
    Rec.fromEntries,
  );

const installedVersion = Effect.fn(function* installedVersion(pack: Package, name: string) {
  const installed = yield* firstInstalled([`${pack.directory}/${NODE_MODULES}/${name}`]);
  return pipe(
    installed,
    Option.flatMap(({ manifest }) => Option.fromUndefinedOr(manifest.version)),
    Option.map((version): readonly [string, string] => [name, version]),
  );
});

const installedOf = Effect.fn(function* installedOf(
  pack: Package,
  pins: Readonly<Record<string, string>>,
) {
  const outside = pipe(
    Rec.keys(pins),
    Arr.filter((name) => !Arr.contains(pack.requires, name)),
  );
  const found = yield* Effect.all(
    pipe(
      outside,
      Arr.map((name) => installedVersion(pack, name)),
    ),
    { concurrency: "unbounded" },
  );
  return Rec.fromEntries(Arr.getSomes(found));
});

const shippedOf = Effect.fn(function* shippedOf(pack: Package) {
  const client = yield* HttpClient.HttpClient;
  const url = `${PUBLIC_REGISTRY}${Str.replace("/", "%2f")(pack.name)}/${pack.version}`;
  const response = yield* HttpClient.filterStatusOk(client).get(url);
  const text = yield* response.text;
  const manifest = decodePackageJson(text);
  if (Option.isNone(manifest)) {
    return yield* PackageJsonUnreadable.make({
      path: url,
      reason: `npm returned a manifest of ${pack.name}@${pack.version} that msch cannot read`,
    });
  }
  const pins = pinsIn(pack, manifest.value);
  const shipped: Shipped = { pack, pins, installed: yield* installedOf(pack, pins) };
  return shipped;
});

const targetsOf = (
  packages: readonly Package[],
  raises: readonly Raise[],
): ReadonlyMap<string, string> =>
  new Map([
    ...pipe(
      packages,
      Arr.map(({ name, version }): readonly [string, string] => [name, version]),
    ),
    ...pipe(
      raises,
      Arr.map(({ name, to }): readonly [string, string] => [name, to]),
    ),
  ]);

const targetOf =
  (targets: ReadonlyMap<string, string>, { pack, installed }: Shipped) =>
  (name: string): Option.Option<string> => {
    if (Arr.contains(pack.requires, name)) {
      return Option.fromUndefinedOr(targets.get(name));
    }
    return Rec.get(installed, name);
  };

const isStale =
  (targets: ReadonlyMap<string, string>) =>
  (shipped: Shipped): boolean =>
    pipe(
      Rec.toEntries(shipped.pins),
      Arr.some(([name, range]) =>
        Option.exists(
          targetOf(targets, shipped)(name),
          (version) => !semver.satisfies(version, range),
        ),
      ),
    );

/** @internal */
export const followingRaises = (
  packages: readonly Package[],
  shipped: readonly Shipped[],
  raises: readonly Raise[],
): readonly Raise[] => {
  const raised = new Set(
    pipe(
      raises,
      Arr.map(({ name }) => name),
    ),
  );
  const targets = targetsOf(packages, raises);
  const following = pipe(
    shipped,
    Arr.filter(({ pack }) => !raised.has(pack.name)),
    Arr.filter(isStale(targets)),
    Arr.flatMap(({ pack }) =>
      pipe(nextVersion(pack.version, FOLLOWING_BUMP), Option.map(raiseFor(pack)), Option.toArray),
    ),
  );
  if (Arr.isReadonlyArrayEmpty(following)) {
    return raises;
  }
  return followingRaises(packages, shipped, [...raises, ...following]);
};

/** @internal */
export const raisesAt = Effect.fn(function* raisesAt(head: string, followed: Followed) {
  const { packages, released, raises } = yield* ownRaisesAt(head, followed);
  const shipped = yield* Effect.forEach(released, shippedOf, { concurrency: LOOKUP_CONCURRENCY });
  return followingRaises(packages, shipped, raises);
});
