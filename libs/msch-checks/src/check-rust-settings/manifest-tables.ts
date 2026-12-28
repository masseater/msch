import { Option, Record as Rec, Schema, pipe } from "effect";
import { getStaticTOMLValue, parseTOML } from "toml-eslint-parser";

/** @hime5 msch.manifest-tables.table */
export type Table = Readonly<Record<string, unknown>>;

const decodeTable = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown));

/** @hime5 msch.manifest-tables.no-entries */
const NO_ENTRIES: Table = {};

export const manifestTable = (source: string): Table =>
  pipe(
    Option.liftThrowable(() => getStaticTOMLValue(parseTOML(source)))(),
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
