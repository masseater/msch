import { Option, Schema } from "effect";

/** @hime5 msch.verify-json.json */
const Json = Schema.fromJsonString(Schema.Unknown);

/** @hime5 msch.verify-json.numbers */
const Numbers = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Finite));

/** @hime5 msch.verify-json.fields */
const Fields = Schema.Record(Schema.String, Schema.Unknown);

/** @hime5 msch.verify-json.items */
const Items = Schema.Array(Schema.Unknown);

/** @hime5 msch.verify-json.names */
const Names = Schema.Array(Schema.String);

/** @hime5 msch.verify-json.null-text */
const NULL_TEXT = "null";

/** @hime5 msch.verify-json.empty-object-text */
const EMPTY_OBJECT_TEXT = "{}";

/** @hime5 msch.verify-json.number-record */
export type NumberRecord = Readonly<Record<string, number>>;

/** @hime5 msch.verify-json.field-record */
export type FieldRecord = Readonly<Record<string, unknown>>;

export const parsedJson = (text: string): Option.Option<unknown> => Schema.decodeOption(Json)(text);

export const jsonText = (value: unknown): string =>
  Option.getOrElse(Schema.encodeOption(Json)(value), () => NULL_TEXT);

export const numbersFromText = (text: string): NumberRecord =>
  Option.getOrElse(Schema.decodeOption(Numbers)(text), (): NumberRecord => ({}));

export const numbersText = (numbers: NumberRecord): string =>
  Option.getOrElse(Schema.encodeOption(Numbers)(numbers), () => EMPTY_OBJECT_TEXT);

export const fieldsOf = (value: unknown): Option.Option<FieldRecord> =>
  Schema.decodeUnknownOption(Fields)(value);

export const itemsOf = (value: unknown): Option.Option<readonly unknown[]> =>
  Schema.decodeUnknownOption(Items)(value);

export const namesOf = (value: unknown): Option.Option<readonly string[]> =>
  Schema.decodeUnknownOption(Names)(value);
