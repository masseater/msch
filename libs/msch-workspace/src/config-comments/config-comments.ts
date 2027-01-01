import { Array as Arr, Option, Order, Predicate, String as Str, pipe } from "effect";
import { parseTOML } from "toml-eslint-parser";
import {
  Parser as YamlParser,
  isAlias,
  isMap,
  isNode,
  isScalar,
  isSeq,
  parseAllDocuments,
} from "yaml";

import { isPlainRecord } from "#/merge-value/index.ts";
import { tomlEntries, tomlTables } from "#/toml-entries/index.ts";
import { childrenOf } from "#/workspace/index.ts";

/** @hime5 msch.config-comments.source-comment */
interface SourceComment {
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

export const collectNodes =
  <Item>(isItem: (value: unknown) => value is Item) =>
  (value: unknown): readonly Item[] => {
    const nested = pipe(childrenOf(value), Arr.flatMap(collectNodes(isItem)));
    if (isItem(value)) {
      return [value, ...nested];
    }
    return nested;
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
  isPlainRecord(value) &&
  value["type"] === "comment" &&
  Predicate.isNumber(value["offset"]) &&
  Predicate.isString(value["source"]);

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

const isSeqItemIndicator = (value: unknown): value is YamlSourceToken =>
  isPlainRecord(value) &&
  value["type"] === "seq-item-ind" &&
  Predicate.isNumber(value["offset"]) &&
  Predicate.isString(value["source"]);

const seqItemIndicatorEntries = (path: readonly string[], node: unknown): readonly KeyedEntry[] => {
  if (!isPlainRecord(node) || !isPlainRecord(node["srcToken"])) {
    return [];
  }
  const { items } = node["srcToken"];
  if (!Arr.isArray(items)) {
    return [];
  }
  return pipe(
    items,
    Arr.flatMap((item) => {
      if (!isPlainRecord(item) || !Arr.isArray(item["start"])) {
        return [];
      }
      return pipe(
        item["start"],
        Arr.filter(isSeqItemIndicator),
        Arr.map((token): KeyedEntry => ({ path, end: token.offset + token.source.length })),
      );
    }),
  );
};

const isDirectSeqEntry = (entry: unknown): boolean =>
  isScalar(entry) || isAlias(entry) || ((isMap(entry) || isSeq(entry)) && Boolean(entry.flow));

const yamlEntries =
  (path: readonly string[]) =>
  (node: unknown): readonly KeyedEntry[] => {
    if (isSeq(node)) {
      return [
        ...seqItemIndicatorEntries(path, node),
        ...pipe(
          node.items,
          Arr.flatMap((item) => [
            ...pipe(
              Option.liftPredicate(item, isDirectSeqEntry),
              Option.flatMap((entry) => rangeAt(entry, VALUE_END)),
              Option.map((at): KeyedEntry => ({ path, end: at })),
              Option.toArray,
            ),
            ...yamlEntries(path)(item),
          ]),
        ),
      ];
    }
    if (!isMap(node)) {
      return [];
    }
    return pipe(
      node.items,
      Arr.flatMap(({ key, value }) =>
        Option.match(keyName(key), {
          onNone: () => [...yamlEntries(path)(key), ...yamlEntries(path)(value)],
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
    Arr.fromIterable(parseAllDocuments(source, { keepSourceTokens: true })),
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

const tomlKeyedEntries = (program: ReturnType<typeof parseTOML>): readonly KeyedEntry[] => [
  ...pipe(
    tomlTables(program),
    Arr.map((table) => ({
      path: pipe(table.resolvedKey, Arr.map(String)),
      end: table.key.range[KEY_END],
    })),
  ),
  ...pipe(
    tomlEntries(program),
    Arr.map(({ path, pair }) => ({
      path,
      end: pair.value.range[VALUE_END],
    })),
  ),
];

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
