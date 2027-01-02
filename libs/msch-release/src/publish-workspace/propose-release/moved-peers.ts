import { decodePackageJson } from "@r_masseater/pnpm-files/npm";
import { afterPrefix } from "@r_masseater/quinvaro";
import { Array as Arr, Option, Record as Rec, pipe } from "effect";
import semver from "semver";

import type { Shipped } from "./shipped-pins.ts";

/** @hime5 msch.moved-peers.workspace-protocol */
const WORKSPACE_PROTOCOL = "workspace:";

const packedRange =
  (version: string) =>
  (written: string): string => {
    if (written === "*" || written === "~") {
      return `~${version}`;
    }
    if (written === "^") {
      return `^${version}`;
    }
    return written;
  };

const nextRanges = (
  { text }: Shipped["pack"],
  targets: ReadonlyMap<string, string>,
): Readonly<Record<string, string>> =>
  pipe(
    decodePackageJson(text),
    Option.flatMap(({ peerDependencies }) => Option.fromUndefinedOr(peerDependencies)),
    Option.getOrElse((): Readonly<Record<string, string>> => ({})),
    Rec.map((specifier, name) =>
      Option.zipWith(
        Option.fromUndefinedOr(targets.get(name)),
        afterPrefix(WORKSPACE_PROTOCOL)(specifier),
        (version, written) => packedRange(version)(written),
      ),
    ),
    Rec.getSomes,
  );

/** @internal */
export const movedPeers = (
  targets: ReadonlyMap<string, string>,
  { pack, peers }: Shipped,
): readonly string[] => {
  const next = nextRanges(pack, targets);
  return pipe(
    Rec.toEntries(peers),
    Arr.filter(([name, range]) =>
      Option.exists(
        Rec.get(next, name),
        (moved) => semver.validRange(moved) !== null && !semver.intersects(range, moved),
      ),
    ),
    Arr.map(([name]) => name),
  );
};
