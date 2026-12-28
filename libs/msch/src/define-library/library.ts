import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { nodeRepositoryFiles } from "@r_masseater/repo-kit/node-repository-files";
import { readManifest } from "@r_masseater/repo-kit/package-dependencies";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  Array as Arr,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { PackUserConfig } from "vite-plus/pack";

import { declarationHooks } from "./declaration-hooks.ts";
import { entriesOf } from "./entries.ts";
import type { LibraryEntry } from "./entries.ts";
import { packExportsOf } from "./published-exports.ts";
import { withPureInitializers } from "./pure-initializers.ts";

export type LibraryPack = Omit<PackUserConfig, "entry" | "exports">;

/** @hime5 msch.library.library-group */
export interface LibraryGroup extends LibraryPack {
  readonly subpaths: readonly string[];
}

/** @hime5 msch.library.library-options */
export interface LibraryOptions extends LibraryPack {
  readonly directory: string;
  readonly groups?: readonly LibraryGroup[];
  readonly entry?: Readonly<Record<string, string>>;
}

/** @hime5 msch.library.wildcard */
const WILDCARD = "*";

/** @hime5 msch.library.primary-pack */
const PRIMARY = 0;

/** @hime5 msch.library.defaults */
const DEFAULTS: LibraryPack = {
  platform: "node",
  fixedExtension: true,
  sourcemap: true,
  dts: { generator: "tsrs" },
  publint: { strict: true },
  inputOptions: { experimental: { attachDebugInfo: "none" } },
  outputOptions: { comments: { jsdoc: false } },
};

const taggedError = Schema.TaggedError;

class UnknownSubpaths extends taggedError<UnknownSubpaths, { readonly brand: unique symbol }>()(
  "UnknownSubpaths",
  { message: Schema.String },
) {}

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

const chunkNamesOf = (groups: readonly LibraryGroup[]): LibraryPack => {
  if (Arr.isReadonlyArrayNonEmpty(groups)) {
    return { hash: "content" };
  }
  return {};
};

const packsOf = (
  entries: readonly LibraryEntry[],
  { directory, groups = [], entry = {}, ...given }: LibraryOptions,
  exports: PackUserConfig["exports"],
): PackUserConfig[] => {
  const shared: LibraryPack = {
    hooks: declarationHooks(directory),
    ...chunkNamesOf(groups),
    ...given,
  };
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

const unknownSubpaths = (
  entries: readonly LibraryEntry[],
  groups: readonly LibraryGroup[],
): readonly string[] =>
  pipe(
    groups,
    Arr.flatMap(({ subpaths }) => subpaths),
    Arr.filter((pattern) => !pipe(entries, Arr.some(inGroup([pattern])))),
  );

const libraryPacks = Effect.fn(function* libraryPacks(options: LibraryOptions) {
  const files = yield* RepositoryFiles;
  const manifest = yield* readManifest(options.directory);
  if (Option.isNone(manifest)) {
    return [];
  }
  const entries = entriesOf(manifest.value);
  const unknown = unknownSubpaths(entries, options.groups ?? []);
  if (Arr.isReadonlyArrayNonEmpty(unknown)) {
    const known = pipe(
      entries,
      Arr.map(({ key }) => key),
      Arr.dedupe,
    );
    return yield* UnknownSubpaths.make({
      message: `The groups of library() name ${Arr.join(unknown, ", ")}, which is no export or bin that ${files.join(options.directory, PACKAGE_JSON_FILE)} builds from source. It builds ${Arr.join(known, ", ")}.`,
    });
  }
  return pipe(
    packsOf(
      entries,
      options,
      packExportsOf({ root: options.directory, manifest: manifest.value, files }),
    ),
    Arr.map(withPureInitializers(options.directory, manifest.value)),
  );
});

export const library = (options: LibraryOptions): Promise<PackUserConfig[]> =>
  Effect.runPromise(libraryPacks(options).pipe(Effect.provide(nodeRepositoryFiles)));
