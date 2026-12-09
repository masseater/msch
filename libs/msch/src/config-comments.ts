import { Array as Arr, Option, Order, Record as Rec, String as Str, pipe } from "effect";
import { parseTOML } from "toml-eslint-parser";
import type { AST } from "toml-eslint-parser";
import { Parser as YamlParser, isMap, isNode, isScalar, isSeq, parseAllDocuments } from "yaml";

/** @hime5 msch.config-comments.source-comment */
export interface SourceComment {
  readonly index: number;
  readonly text: string;
  readonly body: string;
  readonly path: readonly string[];
}

/** @hime5 msch.config-comments.keyed-entry */
interface KeyedEntry {
  readonly path: readonly string[];
  readonly end: number;
}

/** @hime5 msch.config-comments.hash */
const HASH = "#";

/** @hime5 msch.config-comments.line-break */
const LINE_BREAK = "\n";

/** @hime5 msch.config-comments.value-end */
const VALUE_END = 1;

/** @hime5 msch.config-comments.key-end */
const KEY_END = 1;

/** @hime5 msch.config-comments.no-path */
const NO_PATH: readonly string[] = [];

export const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null;

const childrenOf = (value: unknown): readonly unknown[] => {
  if (Arr.isArray(value)) {
    return value;
  }
  if (isRecord(value)) {
    return Rec.values(value);
  }
  return [];
};

export const collectNodes =
  <Item>(isItem: (value: unknown) => value is Item) =>
  (value: unknown): readonly Item[] => {
    if (isItem(value)) {
      return [value];
    }
    return pipe(childrenOf(value), Arr.flatMap(collectNodes(isItem)));
  };

const ByEnd = Order.mapInput(Order.Number, ({ end }: KeyedEntry) => end);

const ByDepth = Order.mapInput(Order.Number, ({ path }: KeyedEntry) => path.length);

const ByEndThenDepth = Order.combine(ByEnd, ByDepth);

const trailedPath =
  (source: string, entries: readonly KeyedEntry[]) =>
  (index: number): readonly string[] => {
    const trailed = pipe(
      entries,
      Arr.filter(
        ({ end }) => end <= index && !Str.includes(LINE_BREAK)(Str.slice(end, index)(source)),
      ),
    );
    return pipe(
      Arr.last(Arr.sort(trailed, ByEndThenDepth)),
      Option.match({ onNone: () => NO_PATH, onSome: ({ path }) => path }),
    );
  };

const hashBody = (text: string): string => Str.slice(HASH.length)(text);

/** @hime5 msch.config-comments.yaml-source-token */
interface YamlSourceToken {
  readonly offset: number;
  readonly source: string;
}

const isYamlComment = (value: unknown): value is YamlSourceToken =>
  isRecord(value) &&
  value["type"] === "comment" &&
  typeof value["offset"] === "number" &&
  typeof value["source"] === "string";

const rangeAt = (node: unknown, position: number): Option.Option<number> =>
  pipe(
    Option.liftPredicate(node, isNode),
    Option.flatMap(({ range }) => Option.fromNullishOr(range)),
    Option.flatMap((range) => Arr.get(range, position)),
  );

const keyName = (key: unknown): Option.Option<string> =>
  pipe(
    Option.liftPredicate(key, isScalar),
    Option.map(({ value }) => String(value)),
  );

const yamlEntries =
  (path: readonly string[]) =>
  (node: unknown): readonly KeyedEntry[] => {
    if (isSeq(node)) {
      return pipe(node.items, Arr.flatMap(yamlEntries(path)));
    }
    if (!isMap(node)) {
      return [];
    }
    return pipe(
      node.items,
      Arr.flatMap(({ key, value }) =>
        Option.match(keyName(key), {
          onNone: () => [],
          onSome: (name) => {
            const keyPath = [...path, name];
            return [
              ...pipe(
                [rangeAt(key, KEY_END), rangeAt(value, VALUE_END)],
                Arr.getSomes,
                Arr.map((at) => ({ path: keyPath, end: at })),
              ),
              ...yamlEntries(keyPath)(value),
            ];
          },
        }),
      ),
    );
  };

const yamlKeyedEntries = (source: string): readonly KeyedEntry[] =>
  pipe(
    Arr.fromIterable(parseAllDocuments(source)),
    Arr.flatMap((document) => yamlEntries(NO_PATH)(document.contents)),
  );

export const yamlSourceComments = (source: string): readonly SourceComment[] => {
  const pathAt = trailedPath(source, yamlKeyedEntries(source));
  return pipe(
    Arr.fromIterable(new YamlParser().parse(source)),
    Arr.flatMap(collectNodes(isYamlComment)),
    Arr.map((token) => ({
      index: token.offset,
      text: token.source,
      body: hashBody(token.source),
      path: pathAt(token.offset),
    })),
  );
};

const tomlKeyName = (part: AST.TOMLBare | AST.TOMLQuoted): string => {
  if (part.type === "TOMLBare") {
    return part.name;
  }
  return part.value;
};

const inlineKeyValues = (value: AST.TOMLContentNode): readonly AST.TOMLKeyValue[] => {
  if (value.type === "TOMLInlineTable") {
    return value.body;
  }
  return [];
};

const tomlKeyValues =
  (path: readonly string[]) =>
  (keyValue: AST.TOMLKeyValue): readonly KeyedEntry[] => {
    const keyPath = [...path, ...pipe(keyValue.key.keys, Arr.map(tomlKeyName))];
    return [
      { path: keyPath, end: keyValue.value.range[VALUE_END] },
      ...pipe(inlineKeyValues(keyValue.value), Arr.flatMap(tomlKeyValues(keyPath))),
    ];
  };

const tomlTable = (table: AST.TOMLTable): readonly KeyedEntry[] => {
  const tablePath = pipe(table.resolvedKey, Arr.map(String));
  return [
    { path: tablePath, end: table.key.range[KEY_END] },
    ...pipe(table.body, Arr.flatMap(tomlKeyValues(tablePath))),
  ];
};

const tomlKeyedEntries = (program: AST.TOMLProgram): readonly KeyedEntry[] =>
  pipe(
    program.body,
    Arr.flatMap(({ body }) => body),
    Arr.flatMap((node) => {
      if (node.type === "TOMLTable") {
        return tomlTable(node);
      }
      return tomlKeyValues(NO_PATH)(node);
    }),
  );

export const tomlSourceComments = (source: string): readonly SourceComment[] => {
  const program = parseTOML(source);
  const pathAt = trailedPath(source, tomlKeyedEntries(program));
  return pipe(
    program.comments,
    Arr.map(({ value, range: [start, end] }) => ({
      index: start,
      text: Str.slice(start, end)(source),
      body: value,
      path: pathAt(start),
    })),
  );
};
