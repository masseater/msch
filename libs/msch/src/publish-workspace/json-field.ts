import { Option, String as Str, pipe } from "effect";
import { isScalar, parseDocument } from "yaml";

/** @hime5 msch.json-field.start */
const START = 0;

/** @hime5 msch.json-field.version-key */
const VERSION_KEY = "version";

const encodeJsonString = (value: string): string =>
  `"${pipe(value, Str.replaceAll("\\", String.raw`\\`), Str.replaceAll('"', String.raw`\"`))}"`;

/** @internal */
export const withPath = (text: string, path: readonly string[], value: string): string => {
  const field = parseDocument(text).getIn(path, true);
  if (!isScalar(field)) {
    return text;
  }
  return pipe(
    Option.fromNullishOr(field.range),
    Option.match({
      onNone: () => text,
      onSome: ([start, end]) =>
        `${Str.slice(START, start)(text)}${encodeJsonString(value)}${Str.slice(end)(text)}`,
    }),
  );
};

/** @internal */
export const withField = (text: string, key: string, value: string): string =>
  withPath(text, [key], value);

/** @internal */
export const withVersion = (text: string, version: string): string =>
  withField(text, VERSION_KEY, version);
