import { DECLARATION_SUFFIXES } from "@r_masseater/hime5";
import { binEntriesOf, exportEntriesOf, targetsIn } from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import { SEPARATOR, segments } from "@r_masseater/quinvaro/path";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import { extname } from "pathe";

import type { PackEntrySource } from "./published.ts";

/** @hime5 msch.public-entries.source */
const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts"]);

/** @hime5 msch.public-entries.built-script-extensions */
const BUILT_SCRIPT_EXTENSIONS = new Set([".ts", ".mts", ".cts", ".js", ".mjs", ".cjs"]);

/** @hime5 msch.public-entries.start */
const START = 0;

/** @hime5 msch.public-entries.first-segment */
const FIRST_SEGMENT = 1;

/** @hime5 msch.public-entries.declaration */
const DECLARATION = ".d.";

/** @hime5 msch.public-entries.bin-label */
const BIN_LABEL = "bin";

/** @hime5 msch.public-entries.public-entry */
export interface PublicEntry {
  readonly label: string;
  readonly source: string;
}

export type EntryManifest = Pick<PackageJson, "name" | "exports" | "bin">;

/** @hime5 msch.public-entries.entry-lookup */
export interface EntryLookup {
  readonly manifest: EntryManifest;
  readonly join: (target: string) => string;
  readonly packEntries: readonly PackEntrySource[];
}

export const isBinEntry = ({ label }: PublicEntry): boolean =>
  Str.startsWith(`${BIN_LABEL} `)(label);

const binsOf = (manifest: EntryManifest): readonly (readonly [string, unknown])[] =>
  pipe(
    binEntriesOf(manifest),
    Arr.map(([name, target]) => [`${BIN_LABEL} ${name}`, target] as const),
  );

/** @hime5 msch.public-entries.relative-prefix */
const RELATIVE_PREFIX = "./";

const stripRelative = (target: string): string => {
  if (Str.startsWith(RELATIVE_PREFIX)(target)) {
    return Str.slice(RELATIVE_PREFIX.length)(target);
  }
  return target;
};

const withoutOutDirectory = (target: string): string => {
  const parts = segments(stripRelative(target));
  const tail = Arr.drop(parts, FIRST_SEGMENT);
  if (Arr.isReadonlyArrayEmpty(tail)) {
    return target;
  }
  return Arr.join(tail, SEPARATOR);
};

const withoutBuiltExtension = (target: string): string => {
  const declaration = pipe(
    DECLARATION_SUFFIXES,
    Arr.findFirst((extension) => Str.endsWith(extension)(target)),
  );
  if (Option.isSome(declaration)) {
    return Str.slice(START, target.length - declaration.value.length)(target);
  }
  const extension = extname(target);
  if (BUILT_SCRIPT_EXTENSIONS.has(extension)) {
    return Str.slice(START, target.length - extension.length)(target);
  }
  return target;
};

export const entryNameOf = (target: string): string =>
  pipe(target, withoutOutDirectory, withoutBuiltExtension);

const sourceOf =
  ({ join, packEntries }: EntryLookup) =>
  (target: string): Option.Option<string> => {
    if (SOURCE_EXTENSIONS.has(extname(target)) && !Str.includes(DECLARATION)(target)) {
      return Option.some(join(target));
    }
    const name = entryNameOf(target);
    return pipe(
      packEntries,
      Arr.findFirst((entry) => entry.name === name),
      Option.map((entry) => entry.source),
    );
  };

export const publicEntriesOf = (lookup: EntryLookup): readonly PublicEntry[] =>
  pipe(
    [...exportEntriesOf(lookup.manifest.exports), ...binsOf(lookup.manifest)],
    Arr.flatMap(([label, held]) =>
      pipe(
        targetsIn(held),
        Arr.map(sourceOf(lookup)),
        Arr.getSomes,
        Arr.map((source) => ({ label, source })),
      ),
    ),
    Arr.dedupeWith((left, right) => left.label === right.label && left.source === right.source),
  );
