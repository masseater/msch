import { Option, Schema, String as Str, pipe } from "effect";
import { isScalar, parseDocument } from "yaml";

/** @hime5 msch.json-field.start */
const START = 0;

/** @hime5 msch.json-field.version-key */
const VERSION_KEY = "version";

/** @hime5 msch.json-field.encode-string */
const encodeJsonString = Schema.encodeOption(Schema.fromJsonString(Schema.String));

/** @internal */
export const withPath = (text: string, path: readonly string[], value: string): string => {
  const field = parseDocument(text).getIn(path, true);
  if (!isScalar(field)) {
    return text;
  }
  return pipe(
    Option.all({
      range: Option.fromNullishOr(field.range),
      encoded: encodeJsonString(value),
    }),
    Option.match({
      onNone: () => text,
      onSome: ({ range: [start, end], encoded }) =>
        `${Str.slice(START, start)(text)}${encoded}${Str.slice(end)(text)}`,
    }),
  );
};

/** @internal */
export const withVersion = (text: string, version: string): string =>
  withPath(text, [VERSION_KEY], version);
