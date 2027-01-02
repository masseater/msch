import { Console, Effect, Option, Schema } from "effect";

/** @hime5 msch.verify-json.json */
const Json = Schema.fromJsonString(Schema.Unknown);

/** @hime5 msch.verify-json.numbers */
const Numbers = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Finite));

/** @hime5 msch.verify-json.fields */
const Fields = Schema.Record(Schema.String, Schema.Unknown);

/** @hime5 msch.verify-json.unknown-list */
const UnknownList = Schema.Array(Schema.Unknown);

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

export const numbersFromText =
  (file: string) =>
  (text: string): Effect.Effect<NumberRecord> =>
    Schema.decodeEffect(Numbers)(text).pipe(
      Effect.tapError(({ message }) =>
        Console.error(`msch verify: ${file} holds no numbers, so it is not used: ${message}`),
      ),
      Effect.orElseSucceed((): NumberRecord => ({})),
    );

export const numbersText = (numbers: NumberRecord): string =>
  Option.getOrElse(Schema.encodeOption(Numbers)(numbers), () => EMPTY_OBJECT_TEXT);

export const fieldsOf = (value: unknown): Option.Option<FieldRecord> =>
  Schema.decodeUnknownOption(Fields)(value);

export const itemsOf = (value: unknown): Option.Option<readonly unknown[]> =>
  Schema.decodeUnknownOption(UnknownList)(value);
