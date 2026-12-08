import { binEntriesOf, exportEntriesOf, targetsIn } from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import type { PackEntrySource } from "./published.ts";

/**
 * Recognizes a TypeScript source file.
 * @hime5 msch.public-entries.source
 */
const SOURCE = /\.[cm]?tsx?$/u;

/**
 * Recognizes a built script or declaration file.
 * @hime5 msch.public-entries.built
 */
const BUILT = /\.(?:d\.)?[cm]?[jt]s$/u;

/**
 * Recognizes the output directory at the start of a built path.
 * @hime5 msch.public-entries.out-directory
 */
const OUT_DIRECTORY = /^(?:\.\/)?[^/]+\//u;

/**
 * Marks a declaration file, which is not a source even when its extension is TypeScript.
 * @hime5 msch.public-entries.declaration
 */
const DECLARATION = ".d.";

/**
 * Labels an entry that a package exposes as a command.
 * @hime5 msch.public-entries.bin-label
 */
const BIN_LABEL = "bin";

/** A module a package exposes to its users, labeled by export or command, with its source file. */
export interface PublicEntry {
  readonly label: string;
  readonly source: string;
}

/** The manifest fields that say what a package exposes. */
export type EntryManifest = Pick<PackageJson, "name" | "exports" | "bin">;

/** What is needed to find the sources of a package's public entries. */
export interface EntryLookup {
  readonly manifest: EntryManifest;
  readonly join: (target: string) => string;
  readonly packEntries: readonly PackEntrySource[];
}

/** Tells whether a public entry is a command. */
export const isBinEntry = ({ label }: PublicEntry): boolean =>
  Str.startsWith(`${BIN_LABEL} `)(label);

/** Lists a package's commands as labeled entries. */
const binsOf = (manifest: EntryManifest): readonly (readonly [string, unknown])[] =>
  pipe(
    binEntriesOf(manifest),
    Arr.map(([name, target]) => [`${BIN_LABEL} ${name}`, target] as const),
  );

/** Derives the pack entry name from a built path. */
export const entryNameOf = (target: string): string =>
  pipe(target, Str.replace(OUT_DIRECTORY, ""), Str.replace(BUILT, ""));

/** Finds the source file of an exported path, directly or through the pack entry that builds it. */
const sourceOf =
  ({ join, packEntries }: EntryLookup) =>
  (target: string): Option.Option<string> => {
    if (SOURCE.test(target) && !Str.includes(DECLARATION)(target)) {
      return Option.some(join(target));
    }
    const name = entryNameOf(target);
    return pipe(
      packEntries,
      Arr.findFirst((entry) => entry.name === name),
      Option.map((entry) => entry.source),
    );
  };

/** Lists every module a package exposes, with its source file. */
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
