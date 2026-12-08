import { Array as Arr, Record as Rec, String as Str, pipe } from "effect";
import { parseTOML } from "toml-eslint-parser";
import { Parser as YamlParser } from "yaml";

/**
 * A comment found in a config file, with its text and offset, so directives in it can be read and
 * reported in place.
 */
export interface SourceComment {
  readonly index: number;
  readonly text: string;
}

/** Tells whether a value is a non-null object whose keys can be read. */
export const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null;

/** Lists the nested values of an array or object so a parse tree can be walked. */
const childrenOf = (value: unknown): readonly unknown[] => {
  if (Arr.isArray(value)) {
    return value;
  }
  if (isRecord(value)) {
    return Rec.values(value);
  }
  return [];
};

/** Walks a parse tree and gathers every node that a guard accepts. */
export const collectNodes =
  <Item>(isItem: (value: unknown) => value is Item) =>
  (value: unknown): readonly Item[] => {
    if (isItem(value)) {
      return [value];
    }
    return pipe(childrenOf(value), Arr.flatMap(collectNodes(isItem)));
  };

/** A token of the YAML concrete syntax tree with its offset and raw text. */
interface YamlSourceToken {
  readonly offset: number;
  readonly source: string;
}

/** Recognizes a comment token in the YAML concrete syntax tree. */
const isYamlComment = (value: unknown): value is YamlSourceToken =>
  isRecord(value) &&
  value["type"] === "comment" &&
  typeof value["offset"] === "number" &&
  typeof value["source"] === "string";

/** Extracts every comment of a YAML source with its offset. */
export const yamlSourceComments = (source: string): readonly SourceComment[] =>
  pipe(
    Arr.fromIterable(new YamlParser().parse(source)),
    Arr.flatMap(collectNodes(isYamlComment)),
    Arr.map((token) => ({ index: token.offset, text: token.source })),
  );

/** Extracts every comment of a TOML source with its offset. */
export const tomlSourceComments = (source: string): readonly SourceComment[] =>
  pipe(
    parseTOML(source).comments,
    Arr.map(({ range: [start, end] }) => ({
      index: start,
      text: Str.slice(start, end)(source),
    })),
  );
