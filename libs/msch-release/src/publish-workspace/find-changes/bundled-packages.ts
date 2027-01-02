import { Array as Arr, Option, pipe } from "effect";

import type { Package } from "#/publish-workspace/release-package.ts";

/**
 * @hime5 msch.bundled-packages.bundled
 * @internal
 */
export interface Bundled {
  readonly file: string;
  readonly path: string;
  readonly takesIn: readonly string[];
  readonly imported: readonly string[];
  readonly isPublic: boolean;
}

/**
 * @hime5 msch.publish.bundled-set
 * @internal
 */
export type BundledPackages = ReadonlyMap<string, Bundled>;

const bundledOf =
  (bundled: BundledPackages) =>
  (name: string): readonly Bundled[] =>
    Option.toArray(Option.fromUndefinedOr(bundled.get(name)));

const reach = (
  bundled: BundledPackages,
  names: readonly string[],
  seen: ReadonlySet<string>,
): ReadonlySet<string> => {
  const fresh = pipe(
    names,
    Arr.filter((name) => bundled.has(name) && !seen.has(name)),
    Arr.dedupe,
  );
  if (Arr.isReadonlyArrayEmpty(fresh)) {
    return seen;
  }
  const inner = pipe(
    fresh,
    Arr.flatMap(bundledOf(bundled)),
    Arr.flatMap(({ takesIn }) => takesIn),
  );
  return reach(bundled, inner, new Set([...seen, ...fresh]));
};

const isPublicIn =
  (bundled: BundledPackages) =>
  (name: string): boolean =>
    pipe(
      bundledOf(bundled)(name),
      Arr.some(({ isPublic }) => isPublic),
    );

const inside = (bundled: BundledPackages, pack: Package): readonly Bundled[] => {
  const separate = pipe([pack.name, ...pack.requires], Arr.filter(isPublicIn(bundled)));
  const first = pipe(
    bundledOf(bundled)(pack.name),
    Arr.flatMap(({ takesIn }) => takesIn),
  );
  const reached = reach(bundled, first, new Set(separate));
  return pipe(Arr.difference([...reached], separate), Arr.flatMap(bundledOf(bundled)));
};

/** @internal */
export const bundledPaths = (bundled: BundledPackages, pack: Package): readonly string[] =>
  pipe(
    inside(bundled, pack),
    Arr.map(({ path }) => path),
  );

/** @internal */
export const bundledSources = (bundled: BundledPackages, pack: Package): readonly Bundled[] => [
  ...bundledOf(bundled)(pack.name),
  ...inside(bundled, pack),
];
