import { RepositoryFiles, nodeRepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  Array as Arr,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import type { PackUserConfig } from "vite-plus/pack";

import { readManifest } from "#/shared/package/index.ts";

import { entriesOf } from "./entries.ts";
import type { LibraryEntry } from "./entries.ts";
import { packExportsOf } from "./published-exports.ts";

/**
 * Build settings a library may set, leaving entries and exports to be derived from its manifest.
 */
export type LibraryPack = Omit<PackUserConfig, "entry" | "exports">;

/** Build settings applied to the subpaths built together in a separate bundle. */
export interface LibraryGroup extends LibraryPack {
  readonly subpaths: readonly string[];
}

/**
 * Workspace directory, extra entries and grouped subpaths from which a library's builds are
 * derived.
 */
export interface LibraryOptions extends LibraryPack {
  readonly directory: string;
  readonly groups?: readonly LibraryGroup[];
  readonly entry?: Readonly<Record<string, string>>;
}

/**
 * Suffix that makes a group subpath match every subpath starting with what comes before it.
 * @hime5 msch.library.wildcard
 */
const WILDCARD = "*";

/**
 * Index of the first build, the only one that runs the package checks.
 * @hime5 msch.library.primary-pack
 */
const PRIMARY = 0;

/**
 * Settings every library build starts from: Node platform, source maps, tsrs declarations and
 * strict publint.
 * @hime5 msch.library.defaults
 */
const DEFAULTS: LibraryPack = {
  platform: "node",
  fixedExtension: true,
  sourcemap: true,
  dts: { generator: "tsrs" },
  publint: { strict: true },
  inputOptions: { experimental: { attachDebugInfo: "none" } },
  outputOptions: { comments: { jsdoc: false } },
};

/** Tells whether a subpath pattern, possibly ending in a wildcard, covers an export key. */
const matches =
  (key: string) =>
  (pattern: string): boolean => {
    if (Str.endsWith(WILDCARD)(pattern)) {
      return Str.startsWith(Str.slice(PRIMARY, -WILDCARD.length)(pattern))(key);
    }
    return key === pattern;
  };

/** Tells whether an entry belongs to a group by its subpaths. */
const inGroup =
  (subpaths: readonly string[]) =>
  ({ key }: LibraryEntry): boolean =>
    pipe(subpaths, Arr.some(matches(key)));

/** Turns entries into the name-to-source map the bundler takes. */
const entryOf = (picked: readonly LibraryEntry[]): Record<string, string> =>
  pipe(
    picked,
    Arr.map(({ name, source }) => [name, source] as const),
    Rec.fromEntries,
  );

/** Turns off publint and attw on every build but the first, so the package is checked once. */
const checkedOnce = (pack: PackUserConfig, index: number): PackUserConfig => {
  if (index === PRIMARY) {
    return pack;
  }
  return { ...pack, publint: false, attw: false };
};

/** Builds the entries no group claims, or nothing when there are none. */
const restPackOf = (
  rest: Readonly<Record<string, string>>,
  shared: LibraryPack,
  exports: PackUserConfig["exports"],
): readonly PackUserConfig[] => {
  if (Rec.isEmptyReadonlyRecord(rest)) {
    return [];
  }
  return [{ ...DEFAULTS, ...shared, entry: { ...rest }, exports }];
};

/** Builds the entries of one group with its own settings. */
const groupPackOf =
  (entries: readonly LibraryEntry[], shared: LibraryPack, exports: PackUserConfig["exports"]) =>
  ({ subpaths, ...settings }: LibraryGroup): PackUserConfig => {
    const picked = pipe(entries, Arr.filter(inGroup(subpaths)));
    return { ...DEFAULTS, ...shared, ...settings, entry: entryOf(picked), exports };
  };

/** Splits a library's entries into the ungrouped build and one build per group. */
const packsOf = (
  entries: readonly LibraryEntry[],
  { directory: _directory, groups = [], entry = {}, ...shared }: LibraryOptions,
  exports: PackUserConfig["exports"],
): PackUserConfig[] => {
  const grouped = inGroup(
    pipe(
      groups,
      Arr.flatMap(({ subpaths }) => subpaths),
    ),
  );
  const ungrouped = pipe(entries, Arr.filter(Predicate.not(grouped)));
  const rest = { ...entryOf(ungrouped), ...entry };
  const groupPacks = pipe(groups, Arr.map(groupPackOf(entries, shared, exports)));
  return pipe([...restPackOf(rest, shared, exports), ...groupPacks], Arr.map(checkedOnce));
};

/** Reads a workspace manifest and derives its builds, or none without a manifest. */
const libraryPacks = Effect.fn("libraryPacks")(function* libraryPacks(options: LibraryOptions) {
  const files = yield* RepositoryFiles;
  const manifest = yield* readManifest(options.directory);
  return Option.match(manifest, {
    onNone: (): PackUserConfig[] => [],
    onSome: (found) =>
      packsOf(
        entriesOf(found),
        options,
        packExportsOf({ root: options.directory, manifest: found, files }),
      ),
  });
});

/** Derives the build configuration of a published library from its package.json exports. */
export const library = (options: LibraryOptions): Promise<PackUserConfig[]> =>
  Effect.runPromise(libraryPacks(options).pipe(Effect.provide(nodeRepositoryFiles)));
