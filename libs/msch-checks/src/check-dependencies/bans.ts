import { requiredStack, stackReplacements } from "@r_masseater/msch-vocabulary";
import { matcher } from "@r_masseater/quinvaro/glob";
import { Array as Arr, Option, Predicate, Record as Rec, String as Str, pipe } from "effect";

import { workspaceOf } from "./declared-dependencies.ts";
import type { Dependency } from "./declared-dependencies.ts";
import type { PackagePeers } from "./own-peers.ts";

/** @hime5 msch.dependency-bans.ban */
interface Ban {
  readonly packages: readonly string[];
  readonly unlessBeside?: readonly string[];
}

/** @hime5 msch.dependency-bans.remotion */
const REMOTION: readonly string[] = ["remotion", "@remotion/*"];

/** @hime5 msch.dependency-bans.drawn-with */
const DRAWN_WITH: readonly string[] = [
  "react",
  "react-dom",
  "@effect/atom-react",
  "tailwindcss",
  "@tailwindcss/*",
];

/** @hime5 msch.dependency-bans.list-separator */
const SEPARATOR = "、";

const askersOf = (peers: PackagePeers, name: string): readonly string[] =>
  pipe(peers, Rec.filter(Arr.contains(name)), Rec.keys, (names) => Arr.sort(names, Str.Order));

const isDrawnWith = (name: string): boolean =>
  Arr.contains(DRAWN_WITH, name) || matcher(DRAWN_WITH)(name);

const companionsOf = (peers: PackagePeers, name: string): readonly string[] => {
  const askers = askersOf(peers, name);
  if (isDrawnWith(name)) {
    return [...REMOTION, ...askers];
  }
  return askers;
};

const reasonFor = (reason: string, name: string, companions: readonly string[]): string => {
  const replacement = pipe(
    Rec.get(stackReplacements, name),
    Option.map((other) => `${name} の代わりに ${other} を使う`),
  );
  const exception = pipe(
    Option.liftPredicate(companions, Arr.isReadonlyArrayNonEmpty),
    Option.map((beside) => `${Arr.join(beside, SEPARATOR)} を使うワークスペースにだけ書ける`),
  );
  return pipe([Option.some(reason), replacement, exception], Arr.getSomes, Arr.join("。"));
};

const bansFor =
  (peers: PackagePeers) =>
  ([reason, globs]: readonly [string, readonly string[]]): readonly (readonly [string, Ban])[] => {
    const asked = pipe(
      Rec.values(peers),
      Arr.flatten,
      Arr.filter(matcher(globs)),
      Arr.filter((name) => !Arr.contains(globs, name)),
      Arr.dedupe,
      (names) => Arr.sort(names, Str.Order),
    );
    const without = (glob: string): readonly string[] =>
      pipe(
        asked,
        Arr.filter((name) => name !== glob && matcher([glob])(name)),
        Arr.map((name) => `!${name}`),
      );
    return pipe(
      [...globs, ...asked],
      Arr.groupBy((name) => reasonFor(reason, name, companionsOf(peers, name))),
      Rec.map((names): Ban => {
        const packages = [...names, ...pipe(names, Arr.flatMap(without), Arr.dedupe)];
        const unlessBeside = companionsOf(peers, Arr.headNonEmpty(names));
        if (Arr.isReadonlyArrayNonEmpty(unlessBeside)) {
          return { packages, unlessBeside };
        }
        return { packages };
      }),
      Rec.toEntries,
    );
  };

/** @stability experimental */
export const stackBans = (peers: PackagePeers): Readonly<Record<string, Ban>> =>
  pipe(Rec.toEntries(requiredStack), Arr.flatMap(bansFor(peers)), Rec.fromEntries);

/** @internal */
export const askedPeers = (
  peers: PackagePeers,
  dependencies: readonly Dependency[],
): readonly Dependency[] => {
  const isBanned = matcher(pipe(Rec.values(requiredStack), Arr.flatten));
  const namesOf = Arr.map(({ name }: Dependency) => name);
  const byWorkspace: Readonly<Record<string, readonly string[]>> = pipe(
    dependencies,
    Arr.groupBy(workspaceOf),
    Rec.map(namesOf),
  );
  const besides = (dependency: Dependency): readonly string[] =>
    byWorkspace[workspaceOf(dependency)] ?? [];
  const isRemotion = matcher(REMOTION);
  const isDrawn = (dependency: Dependency): boolean =>
    isDrawnWith(dependency.name) && pipe(besides(dependency), Arr.some(isRemotion));
  const isAsked = (dependency: Dependency): boolean =>
    pipe(
      besides(dependency),
      Arr.some((name) => Arr.contains(peers[name] ?? [], dependency.name)),
    );
  return pipe(
    dependencies,
    Arr.filter(({ name }) => isBanned(name)),
    Arr.filter(Predicate.not(isDrawn)),
    Arr.filter(isAsked),
  );
};
