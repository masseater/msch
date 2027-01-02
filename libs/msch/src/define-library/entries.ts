import { SCRIPT_EXTENSION } from "@r_masseater/glossary";
import { binEntriesOf, publicEntriesOf } from "@r_masseater/pnpm-files";
import type { optionalPeerNames } from "@r_masseater/pnpm-files";
import { Array as Arr, Match, Predicate, String as Str, pipe } from "effect";
import { extname } from "pathe";

/** @hime5 msch.entries.root-subpath */
const ROOT_SUBPATH = ".";

/** @hime5 msch.entries.subpath-prefix */
const SUBPATH_PREFIX = "./";

type PackageJson = Parameters<typeof optionalPeerNames>[0];
type PublicEntry = ReturnType<typeof publicEntriesOf>[number];

/** @hime5 msch.entries.library-entry */
export interface LibraryEntry {
  readonly key: string;
  readonly name: string;
  readonly source: string;
}

/** @hime5 msch.define-library.entries.source-extensions */
const SOURCE_EXTENSIONS: ReadonlySet<string> = new Set([
  SCRIPT_EXTENSION.ts,
  SCRIPT_EXTENSION.tsx,
  SCRIPT_EXTENSION.mts,
  SCRIPT_EXTENSION.cts,
]);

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

const entryNameOf = (name: string, condition: string, index: number): string => {
  if (index === PRIMARY) {
    return name;
  }
  return `${name}${CONDITION_SEPARATOR}${condition}`;
};

const exportEntries = ({ subpath, targets }: PublicEntry): readonly LibraryEntry[] => {
  const name = subpathNameOf(subpath);
  return pipe(
    targets,
    Arr.filter(({ file }) => isSource(file)),
    Arr.dedupeWith((left, right) => left.file === right.file),
    Arr.map(({ condition, file }, index) => ({
      key: subpath,
      name: entryNameOf(name, condition, index),
      source: file,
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
  const exported = pipe(publicEntriesOf(manifest), Arr.flatMap(exportEntries));
  return [...exported, ...binOnlyEntries(exported)(sourceBinsOf(manifest))];
};
