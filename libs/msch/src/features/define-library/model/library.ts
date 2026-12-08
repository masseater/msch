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

export type LibraryPack = Omit<PackUserConfig, "entry" | "exports">;

export interface LibraryGroup extends LibraryPack {
  readonly subpaths: readonly string[];
}

export interface LibraryOptions extends LibraryPack {
  readonly directory: string;
  readonly groups?: readonly LibraryGroup[];
  readonly entry?: Readonly<Record<string, string>>;
}

/** @hime5 msch.library.wildcard Suffix that makes a group subpath match every subpath starting with what comes before it. */
const WILDCARD = "*";

/** @hime5 msch.library.primary-pack Index of the first build, the only one that runs the package checks. */
const PRIMARY = 0;

/** @hime5 msch.library.defaults Settings every library build starts from: Node platform, source maps, tsrs declarations and strict publint. */
const DEFAULTS: LibraryPack = {
  platform: "node",
  fixedExtension: true,
  sourcemap: true,
  dts: { generator: "tsrs" },
  publint: { strict: true },
  inputOptions: { experimental: { attachDebugInfo: "none" } },
  outputOptions: { comments: { jsdoc: false } },
};

const matches =
  (key: string) =>
  (pattern: string): boolean => {
    if (Str.endsWith(WILDCARD)(pattern)) {
      return Str.startsWith(Str.slice(PRIMARY, -WILDCARD.length)(pattern))(key);
    }
    return key === pattern;
  };

const inGroup =
  (subpaths: readonly string[]) =>
  ({ key }: LibraryEntry): boolean =>
    pipe(subpaths, Arr.some(matches(key)));

const entryOf = (picked: readonly LibraryEntry[]): Record<string, string> =>
  pipe(
    picked,
    Arr.map(({ name, source }) => [name, source] as const),
    Rec.fromEntries,
  );

const checkedOnce = (pack: PackUserConfig, index: number): PackUserConfig => {
  if (index === PRIMARY) {
    return pack;
  }
  return { ...pack, publint: false, attw: false };
};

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

const groupPackOf =
  (entries: readonly LibraryEntry[], shared: LibraryPack, exports: PackUserConfig["exports"]) =>
  ({ subpaths, ...settings }: LibraryGroup): PackUserConfig => {
    const picked = pipe(entries, Arr.filter(inGroup(subpaths)));
    return { ...DEFAULTS, ...shared, ...settings, entry: entryOf(picked), exports };
  };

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

export const library = (options: LibraryOptions): Promise<PackUserConfig[]> =>
  Effect.runPromise(libraryPacks(options).pipe(Effect.provide(nodeRepositoryFiles)));
