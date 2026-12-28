import { readStaticToml } from "@r_masseater/msch-workspace/toml-entries";
import { Option, Record as Rec, Schema, pipe } from "effect";

/** @hime5 msch.manifest-tables.table */
export type Table = Readonly<Record<string, unknown>>;

const decodeTable = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown));

/** @hime5 msch.manifest-tables.no-entries */
const NO_ENTRIES: Table = {};

export const manifestTable = (source: string): Table =>
  pipe(
    readStaticToml(source),
    Option.flatMap(decodeTable),
    Option.getOrElse(() => NO_ENTRIES),
  );

export const tableAt = (manifest: Table, path: readonly string[]): Table => {
  let table = manifest;
  for (const key of path) {
    table = pipe(
      Rec.get(table, key),
      Option.flatMap(decodeTable),
      Option.getOrElse(() => NO_ENTRIES),
    );
  }
  return table;
};
