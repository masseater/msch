import {
  ROOT_SUBPATH,
  SUBPATH_PREFIX,
  binEntriesOf,
  exportEntriesOf,
} from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import { Array as Arr, Match, Predicate, Record as Rec, String as Str, pipe } from "effect";

export interface LibraryEntry {
  readonly key: string;
  readonly name: string;
  readonly source: string;
}

type Conditioned = readonly [condition: string, target: string];

/** @hime5 msch.entries.source Matches TypeScript file extensions, telling a source target from a built one. */
const SOURCE = /\.[cm]?tsx?$/u;

/** @hime5 msch.entries.declaration Infix of declaration files, which are TypeScript by extension but never built. */
const DECLARATION = ".d.";

/** @hime5 msch.entries.root-entry Output name given to the package's root export. */
const ROOT_ENTRY = "index";

/** @hime5 msch.entries.condition-separator Joins a subpath name with its export condition when one subpath has several source files. */
const CONDITION_SEPARATOR = ".";

/** @hime5 msch.entries.relative-prefix Leading part of a package.json target that the build input leaves out. */
const RELATIVE_PREFIX = "./";

/** @hime5 msch.entries.primary Index of the first source of a subpath, which keeps the plain subpath name. */
const PRIMARY = 0;

export const isSource = (target: string): boolean =>
  SOURCE.test(target) && !Str.includes(DECLARATION)(target);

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
