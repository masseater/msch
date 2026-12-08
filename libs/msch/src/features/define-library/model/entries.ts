import {
  ROOT_SUBPATH,
  SUBPATH_PREFIX,
  binEntriesOf,
  exportEntriesOf,
} from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import { Array as Arr, Match, Predicate, Record as Rec, String as Str, pipe } from "effect";

/**
 * One module a library build bundles, with the export subpath or bin command it serves and its
 * TypeScript file.
 */
export interface LibraryEntry {
  readonly key: string;
  readonly name: string;
  readonly source: string;
}

/** Export condition paired with the file it points to. */
type Conditioned = readonly [condition: string, target: string];

/**
 * Matches TypeScript file extensions, telling a source target from a built one.
 * @hime5 msch.entries.source
 */
const SOURCE = /\.[cm]?tsx?$/u;

/**
 * Infix of declaration files, which are TypeScript by extension but never built.
 * @hime5 msch.entries.declaration
 */
const DECLARATION = ".d.";

/**
 * Output name given to the package's root export.
 * @hime5 msch.entries.root-entry
 */
const ROOT_ENTRY = "index";

/**
 * Joins a subpath name with its export condition when one subpath has several source files.
 * @hime5 msch.entries.condition-separator
 */
const CONDITION_SEPARATOR = ".";

/**
 * Leading part of a package.json target that the build input leaves out.
 * @hime5 msch.entries.relative-prefix
 */
const RELATIVE_PREFIX = "./";

/**
 * Index of the first source of a subpath, which keeps the plain subpath name.
 * @hime5 msch.entries.primary
 */
const PRIMARY = 0;

/**
 * Tells whether a package.json target points at TypeScript source rather than built output or
 * declarations.
 */
export const isSource = (target: string): boolean =>
  SOURCE.test(target) && !Str.includes(DECLARATION)(target);

/**
 * Drops the leading dot-slash from a package.json target so it can be used as a build input path.
 */
export const relativeOf = (target: string): string => {
  if (Str.startsWith(RELATIVE_PREFIX)(target)) {
    return Str.slice(RELATIVE_PREFIX.length)(target);
  }
  return target;
};

/** Output name of an export subpath, with the root export named index. */
const subpathNameOf = (subpath: string): string =>
  Match.value(subpath).pipe(
    Match.when(ROOT_SUBPATH, () => ROOT_ENTRY),
    Match.orElse(Str.slice(SUBPATH_PREFIX.length)),
  );

/**
 * Walks nested export conditions and collects every condition whose target is TypeScript source.
 */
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

/**
 * Output name for one source of a subpath, adding the condition after the first so distinct files
 * do not overwrite each other.
 */
const entryNameOf = (name: string, condition: string, index: number): string => {
  if (index === PRIMARY) {
    return name;
  }
  return `${name}${CONDITION_SEPARATOR}${condition}`;
};

/** Build entries for one export subpath, one for each distinct source file it points at. */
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

/** Tells whether a bin's source is already built as an export entry. */
const isExportedBy =
  (exported: readonly LibraryEntry[]) =>
  ([, source]: readonly [string, string]): boolean =>
    pipe(
      exported,
      Arr.some((entry) => entry.source === source),
    );

/** Build entries for bin commands whose source no export already covers. */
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

/** Bin commands of a manifest whose target is TypeScript source, with the target made relative. */
export const sourceBinsOf = (manifest: PackageJson): readonly (readonly [string, string])[] =>
  pipe(
    binEntriesOf(manifest),
    Arr.filter(([, target]) => isSource(target)),
    Arr.map(([command, target]) => [command, relativeOf(target)] as const),
  );

/** Every module the library build must bundle: export sources first, then bins no export covers. */
export const entriesOf = (manifest: PackageJson): readonly LibraryEntry[] => {
  const exported = pipe(exportEntriesOf(manifest.exports), Arr.flatMap(exportEntries));
  return [...exported, ...binOnlyEntries(exported)(sourceBinsOf(manifest))];
};
