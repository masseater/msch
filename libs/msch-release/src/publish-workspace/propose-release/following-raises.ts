import { Array as Arr, Effect, Option, Record as Rec, pipe } from "effect";
import semver from "semver";

import { nextVersion } from "#/publish-workspace/bump.ts";
import type { Bump } from "#/publish-workspace/bump.ts";
import { ownRaisesAt } from "#/publish-workspace/find-changes/index.ts";
import { raiseFor } from "#/publish-workspace/raise.ts";
import type { Raise } from "#/publish-workspace/raise.ts";

import { withInstalledPins } from "./installed-pins.ts";
import { movedPeers } from "./moved-peers.ts";
import { shippedOf } from "./shipped-pins.ts";
import type { Shipped } from "./shipped-pins.ts";

type Package = Parameters<typeof raiseFor>[0];

/** @hime5 msch.following-raises.lookup-concurrency */
const LOOKUP_CONCURRENCY = 4;

/** @hime5 msch.following-raises.bump */
const FOLLOWING_BUMP: Bump = "patch";

/** @hime5 msch.following-raises.moved-peer-bump */
const MOVED_PEER_BUMP: Bump = "minor";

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

const reasonsOf =
  (targets: ReadonlyMap<string, string>) =>
  (shipped: Shipped): readonly string[] =>
    pipe(
      Rec.toEntries(shipped.pins),
      Arr.filter(([name, range]) =>
        Option.exists(
          targetOf(targets, shipped)(name),
          (version) => !semver.satisfies(version, range),
        ),
      ),
      Arr.map(([name]) => `依存の ${name} が上がったため`),
    );

const movedReasons = (moved: readonly string[]): readonly string[] =>
  pipe(
    moved,
    Arr.map((name) => `peer の ${name} の範囲が前の版の範囲と重ならなくなったため`),
  );

const withMovedPeers =
  (targets: ReadonlyMap<string, string>, shipped: readonly Shipped[]) =>
  (raise: Raise): Raise =>
    pipe(
      shipped,
      Arr.findFirst(({ pack }) => pack.name === raise.name),
      Option.flatMap((each) => {
        const moved = movedPeers(targets, each);
        const reasons = [...raise.reasons, ...movedReasons(moved)];
        return pipe(
          nextVersion(each.pack.base, MOVED_PEER_BUMP),
          Option.filter((to) => Arr.isReadonlyArrayNonEmpty(moved) && semver.gt(to, raise.to)),
          Option.map(raiseFor(each.pack, reasons)),
        );
      }),
      Option.getOrElse(() => raise),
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
    Arr.map((each) => ({ pack: each.pack, reasons: reasonsOf(targets)(each) })),
    Arr.filter(({ reasons }) => Arr.isReadonlyArrayNonEmpty(reasons)),
    Arr.flatMap(({ pack, reasons }) =>
      pipe(
        nextVersion(pack.base, FOLLOWING_BUMP),
        Option.map(raiseFor(pack, reasons)),
        Option.toArray,
      ),
    ),
  );
  const widened = pipe(raises, Arr.map(withMovedPeers(targets, shipped)));
  const isSettled = pipe(
    widened,
    Arr.every((raise, index) => raise === raises[index]),
  );
  if (isSettled && Arr.isReadonlyArrayEmpty(following)) {
    return raises;
  }
  return followingRaises(packages, shipped, [...widened, ...following]);
};

const alignedWith =
  (shipped: readonly Shipped[]) =>
  (raise: Raise): Raise =>
    pipe(
      shipped,
      Arr.findFirst(({ pack }) => pack.name === raise.name),
      Option.match({
        onNone: () => raise,
        onSome: ({ installed }) => ({
          ...raise,
          manifest: {
            ...raise.manifest,
            text: withInstalledPins(raise.manifest.text, installed),
          },
        }),
      }),
    );

/** @internal */
export const raisesAt = Effect.fn(function* raisesAt(head: string) {
  const { packages, released, raises } = yield* ownRaisesAt(head);
  const shipped = yield* Effect.forEach(released, shippedOf, { concurrency: LOOKUP_CONCURRENCY });
  return pipe(followingRaises(packages, shipped, raises), Arr.map(alignedWith(shipped)));
});
