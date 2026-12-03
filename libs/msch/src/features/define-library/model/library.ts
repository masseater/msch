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
import type { ExportsOptions } from "vite/pack";

import { readManifest } from "#/entities/package/index.ts";
import { RepositoryFiles, nodeRepositoryFiles } from "#/shared/lib/repository-files.ts";

import { entriesOf } from "./entries.ts";
import type { LibraryEntry } from "./entries.ts";
import { exportsOf } from "./published-exports.ts";

export type LibraryPack = Omit<PackUserConfig, "entry" | "exports">;

export interface LibraryGroup extends LibraryPack {
  readonly subpaths: readonly string[];
}

export interface LibraryOptions extends LibraryPack {
  readonly directory: string;
  readonly groups?: readonly LibraryGroup[];
  readonly entry?: Readonly<Record<string, string>>;
}

const WILDCARD = "*";
const PRIMARY = 0;

const DEFAULTS: LibraryPack = {
  platform: "node",
  fixedExtension: true,
  sourcemap: true,
  dts: { generator: "tsrs" },
  publint: { strict: true },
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
  exports: ExportsOptions,
): readonly PackUserConfig[] => {
  if (Rec.isEmptyReadonlyRecord(rest)) {
    return [];
  }
  return [{ ...DEFAULTS, ...shared, entry: { ...rest }, exports }];
};

const groupPackOf =
  (entries: readonly LibraryEntry[], shared: LibraryPack, exports: ExportsOptions) =>
  ({ subpaths, ...settings }: LibraryGroup): PackUserConfig => {
    const picked = pipe(entries, Arr.filter(inGroup(subpaths)));
    return { ...DEFAULTS, ...shared, ...settings, entry: entryOf(picked), exports };
  };

const packsOf = (
  entries: readonly LibraryEntry[],
  { directory: _directory, groups = [], entry = {}, ...shared }: LibraryOptions,
  exports: ExportsOptions,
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
        exportsOf({ root: options.directory, manifest: found, files }),
      ),
  });
});

export const library = (options: LibraryOptions): Promise<PackUserConfig[]> =>
  Effect.runPromise(libraryPacks(options).pipe(Effect.provide(nodeRepositoryFiles)));
