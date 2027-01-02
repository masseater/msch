import { DECLARATION_EXTENSIONS, SCRIPT_EXTENSION } from "@r_masseater/glossary";
import { binEntriesOf, publicEntriesOf as exportedEntriesOf } from "@r_masseater/pnpm-files";
import type { optionalPeerNames } from "@r_masseater/pnpm-files";
import { segments, withoutPrefix } from "@r_masseater/quinvaro";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import { extname } from "pathe";

import type { PackEntrySource } from "./published.ts";

/** @hime5 msch.public-entries.separator */
const SEPARATOR = "/";

type PackageJson = Parameters<typeof optionalPeerNames>[0];

/** @hime5 msch.public-entries.source-extensions */
const SOURCE_EXTENSIONS: ReadonlySet<string> = new Set([
  SCRIPT_EXTENSION.ts,
  SCRIPT_EXTENSION.tsx,
  SCRIPT_EXTENSION.mts,
  SCRIPT_EXTENSION.cts,
]);

/** @hime5 msch.public-entries.built-script-extensions */
const BUILT_SCRIPT_EXTENSIONS: ReadonlySet<string> = new Set([
  SCRIPT_EXTENSION.ts,
  SCRIPT_EXTENSION.mts,
  SCRIPT_EXTENSION.cts,
  SCRIPT_EXTENSION.js,
  SCRIPT_EXTENSION.mjs,
  SCRIPT_EXTENSION.cjs,
]);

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

/** @hime5 msch.public-entries.labeled-target */
type LabeledTarget = readonly [label: string, target: string];

const exportsOf = (manifest: EntryManifest): readonly LabeledTarget[] =>
  pipe(
    exportedEntriesOf(manifest),
    Arr.flatMap(({ subpath, targets }) =>
      pipe(
        targets,
        Arr.map(({ file }): LabeledTarget => [subpath, file]),
      ),
    ),
  );

const binsOf = (manifest: EntryManifest): readonly LabeledTarget[] =>
  pipe(
    binEntriesOf(manifest),
    Arr.map(([name, target]): LabeledTarget => [`${BIN_LABEL} ${name}`, target]),
  );

/** @hime5 msch.public-entries.relative-prefix */
const RELATIVE_PREFIX = "./";

const stripRelative = withoutPrefix(RELATIVE_PREFIX);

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
    DECLARATION_EXTENSIONS,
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
    [...exportsOf(lookup.manifest), ...binsOf(lookup.manifest)],
    Arr.map(([label, target]) =>
      pipe(
        sourceOf(lookup)(target),
        Option.map((source) => ({ label, source })),
      ),
    ),
    Arr.getSomes,
    Arr.dedupeWith((left, right) => left.label === right.label && left.source === right.source),
  );
