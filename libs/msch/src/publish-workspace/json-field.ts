import { Array as Arr, Option, String as Str, pipe } from "effect";
import { isMap, isScalar, parseDocument } from "yaml";

/** @hime5 msch.json-field.start */
const START = 0;

/** @hime5 msch.json-field.version-key */
const VERSION_KEY = "version";

const encodeJsonString = (value: string): string =>
  `"${pipe(value, Str.replaceAll("\\", String.raw`\\`), Str.replaceAll('"', String.raw`\"`))}"`;

/** @internal */
export const withField = (text: string, key: string, value: string): string => {
  const document = parseDocument(text);
  if (!isMap(document.contents)) {
    return text;
  }
  const pair = pipe(
    document.contents.items,
    Arr.findFirst((item) => isScalar(item.key) && item.key.value === key && isScalar(item.value)),
  );
  if (Option.isNone(pair) || !isScalar(pair.value.value)) {
    return text;
  }
  const { range } = pair.value.value;
  return pipe(
    Option.fromNullishOr(range),
    Option.match({
      onNone: () => text,
      onSome: ([start, end]) =>
        `${Str.slice(START, start)(text)}${encodeJsonString(value)}${Str.slice(end)(text)}`,
    }),
  );
};

/** @internal */
export const withVersion = (text: string, version: string): string =>
  withField(text, VERSION_KEY, version);
