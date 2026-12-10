import {
  ROOT_SUBPATH,
  SUBPATH_PREFIX,
  binEntriesOf,
  exportEntriesOf,
} from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import { Array as Arr, Match, Predicate, Record as Rec, String as Str, pipe } from "effect";
import { extname } from "pathe";

/** @hime5 msch.entries.library-entry */
export interface LibraryEntry {
  readonly key: string;
  readonly name: string;
  readonly source: string;
}

/** @hime5 msch.entries.conditioned */
type Conditioned = readonly [condition: string, target: string];

/** @hime5 msch.entries.source */
const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts"]);

/** @hime5 msch.entries.declaration */
const DECLARATION = ".d.";

/** @hime5 msch.entries.root-entry */
const ROOT_ENTRY = "index";

/** @hime5 msch.entries.condition-separator */
const CONDITION_SEPARATOR = ".";

/** @hime5 msch.entries.relative-prefix */
const RELATIVE_PREFIX = "./";

/** @hime5 msch.entries.primary */
const PRIMARY = 0;

export const isSource = (target: string): boolean =>
  SOURCE_EXTENSIONS.has(extname(target)) && !Str.includes(DECLARATION)(target);

export const relativeOf = (target: string): string => {
  if (Str.startsWith(RELATIVE_PREFIX)(target)) {
    return Str.slice(RELATIVE_PREFIX.length)(target);
  }
  return target;
};

const subpathNameOf = (subpath: string): string =>
  Match.value(subpath).pipe(
    Match.when(ROOT_SUBPATH, () => ROOT_ENTRY),
    Match.orElse(Str.slice(SUBPATH_PREFIX.length)),
  );

const conditionedSources = (condition: string, held: unknown): readonly Conditioned[] => {
  if (Predicate.isString(held)) {
    return pipe(
      [[condition, held] as const],
      Arr.filter(([, target]) => isSource(target)),
    );
  }
  if (!Predicate.isObject(held)) {
    return [];
  }
  return pipe(
    Rec.toEntries(held),
    Arr.flatMap(([key, value]) => conditionedSources(key, value)),
  );
};

const entryNameOf = (name: string, condition: string, index: number): string => {
  if (index === PRIMARY) {
    return name;
  }
  return `${name}${CONDITION_SEPARATOR}${condition}`;
};

const exportEntries = ([subpath, held]: readonly [string, unknown]): readonly LibraryEntry[] => {
  const name = subpathNameOf(subpath);
  return pipe(
    conditionedSources(ROOT_SUBPATH, held),
    Arr.dedupeWith(([, left], [, right]) => left === right),
    Arr.map(([condition, target], index) => ({
      key: subpath,
      name: entryNameOf(name, condition, index),
      source: relativeOf(target),
    })),
  );
};

const isExportedBy =
  (exported: readonly LibraryEntry[]) =>
  ([, source]: readonly [string, string]): boolean =>
    pipe(
      exported,
      Arr.some((entry) => entry.source === source),
    );

const binOnlyEntries =
  (exported: readonly LibraryEntry[]) =>
  (bins: readonly (readonly [string, string])[]): readonly LibraryEntry[] => {
    const binOnly = Predicate.not(isExportedBy(exported));
    return pipe(
      bins,
      Arr.filter(binOnly),
      Arr.map(([command, source]) => ({ key: command, name: command, source })),
    );
  };

export const sourceBinsOf = (manifest: PackageJson): readonly (readonly [string, string])[] =>
  pipe(
    binEntriesOf(manifest),
    Arr.filter(([, target]) => isSource(target)),
    Arr.map(([command, target]) => [command, relativeOf(target)] as const),
  );

export const entriesOf = (manifest: PackageJson): readonly LibraryEntry[] => {
  const exported = pipe(exportEntriesOf(manifest.exports), Arr.flatMap(exportEntries));
  return [...exported, ...binOnlyEntries(exported)(sourceBinsOf(manifest))];
};
