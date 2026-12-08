import { binEntriesOf, exportEntriesOf, targetsIn } from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import type { PackEntrySource } from "./published.ts";

/** @hime5 msch.public-entries.source */
const SOURCE = /\.[cm]?tsx?$/u;

/** @hime5 msch.public-entries.built */
const BUILT = /\.(?:d\.)?[cm]?[jt]s$/u;

/** @hime5 msch.public-entries.out-directory */
const OUT_DIRECTORY = /^(?:\.\/)?[^/]+\//u;

/** @hime5 msch.public-entries.declaration */
const DECLARATION = ".d.";

/** @hime5 msch.public-entries.bin-label */
const BIN_LABEL = "bin";

/** @hime5 msch.public-entries.public-entry */
export interface PublicEntry {
  readonly label: string;
  readonly source: string;
}

/** @hime5 msch.public-entries.entry-manifest */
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

export const entryNameOf = (target: string): string =>
  pipe(target, Str.replace(OUT_DIRECTORY, ""), Str.replace(BUILT, ""));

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
