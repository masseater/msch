import { allSimpleCommands } from "@r_masseater/node-repo/shell-commands";
import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";
import { parseTOML } from "toml-eslint-parser";
import type { AST } from "toml-eslint-parser";
import { isMap, isPair, isScalar, isSeq, parseDocument } from "yaml";

import { positionOf } from "#/text-position.ts";

/** @hime5 msch.version-pins.pin */
export interface Pin {
  readonly line: number;
  readonly column: number;
  readonly text: string;
  readonly version: string;
}

/** @hime5 msch.version-pins.setup-input */
const SETUP_INPUT = "node-version";

/** @hime5 msch.version-pins.node-tools */
const NODE_TOOLS: readonly string[] = ["node", "nodejs"];

/** @hime5 msch.version-pins.tools-table */
const TOOLS_TABLE = "tools";

/** @hime5 msch.version-pins.version-key */
const VERSION_KEY = "version";

/** @hime5 msch.version-pins.line-break */
const LINE_BREAK = "\n";

/** @hime5 msch.version-pins.path-separator */
const PATH_SEPARATOR = ".";

/** @hime5 msch.version-pins.tool-path-length */
const TOOL_PATH_LENGTH = 2;

/** @hime5 msch.version-pins.first */
const FIRST = 0;

/** @hime5 msch.version-pins.second */
const SECOND = 1;

/** @hime5 msch.version-pins.first-column */
const FIRST_COLUMN = 1;

const scalarVersion = (value: unknown): Option.Option<string> => {
  if (isScalar(value) && (Predicate.isString(value.value) || Predicate.isNumber(value.value))) {
    return Option.some(String(value.value));
  }
  return Option.none();
};

const scalarRange = (node: unknown): Option.Option<readonly [number, number, number]> =>
  pipe(
    Option.liftPredicate(node, isScalar),
    Option.flatMap(({ range }) => Option.fromNullishOr(range)),
  );

const setupPin =
  (source: string) =>
  (pair: unknown): Option.Option<Pin> =>
    Option.gen(function* setupInputPin() {
      const { key, value } = yield* Option.liftPredicate(pair, isPair);
      const name = yield* Option.liftPredicate(key, isScalar);
      yield* Option.liftPredicate(name.value, (text) => text === SETUP_INPUT);
      const version = yield* scalarVersion(value);
      const [from] = yield* scalarRange(key);
      const [, to] = yield* scalarRange(value);
      return { ...positionOf(source)(from), text: Str.slice(from, to)(source), version };
    });

const setupPinsIn =
  (source: string) =>
  (node: unknown): readonly Pin[] => {
    if (isPair(node)) {
      return [...Option.toArray(setupPin(source)(node)), ...setupPinsIn(source)(node.value)];
    }
    if (isMap(node) || isSeq(node)) {
      return pipe(node.items, Arr.flatMap(setupPinsIn(source)));
    }
    return [];
  };

export const setupPins = (source: string): readonly Pin[] =>
  setupPinsIn(source)(parseDocument(source).contents);

const toolVersionsPin = (line: string, index: number): readonly Pin[] =>
  pipe(
    allSimpleCommands(line),
    Arr.head,
    Option.flatMap(({ words }) =>
      Option.all({ tool: Arr.get(words, FIRST), version: Arr.get(words, SECOND) }),
    ),
    Option.filter(({ tool }) => Arr.contains(NODE_TOOLS, tool)),
    Option.map(({ tool, version }): Pin => ({
      line: index + SECOND,
      column: FIRST_COLUMN,
      text: `${tool} ${version}`,
      version,
    })),
    Option.toArray,
  );

export const toolVersionsPins = (source: string): readonly Pin[] =>
  pipe(Str.split(LINE_BREAK)(source), Arr.flatMap(toolVersionsPin));

/** @hime5 msch.version-pins.toml-entry */
interface TomlEntry {
  readonly path: readonly string[];
  readonly pair: AST.TOMLKeyValue;
}

const keyName = (part: AST.TOMLBare | AST.TOMLQuoted): string => {
  if (part.type === "TOMLBare") {
    return part.name;
  }
  return part.value;
};

const entriesOf =
  (prefix: readonly string[]) =>
  (pair: AST.TOMLKeyValue): readonly TomlEntry[] => {
    const path = [...prefix, ...pipe(pair.key.keys, Arr.map(keyName))];
    if (pair.value.type === "TOMLInlineTable") {
      return [{ path, pair }, ...pipe(pair.value.body, Arr.flatMap(entriesOf(path)))];
    }
    return [{ path, pair }];
  };

const entriesOfItem = (item: AST.TOMLKeyValue | AST.TOMLTable): readonly TomlEntry[] => {
  if (item.type === "TOMLTable") {
    const prefix = pipe(item.resolvedKey, Arr.map(String));
    return pipe(item.body, Arr.flatMap(entriesOf(prefix)));
  }
  return entriesOf([])(item);
};

const tomlEntries = (program: AST.TOMLProgram): readonly TomlEntry[] =>
  pipe(
    program.body,
    Arr.flatMap(({ body }) => body),
    Arr.flatMap(entriesOfItem),
  );

const stringOf = (value: AST.TOMLContentNode): Option.Option<string> => {
  if (value.type === "TOMLValue" && value.kind === "string") {
    return Option.some(value.value);
  }
  return Option.none();
};

const pathText = (path: readonly string[]): string => Arr.join(path, PATH_SEPARATOR);

const versionEntry =
  (entries: readonly TomlEntry[], path: readonly string[]) => (): Option.Option<string> =>
    pipe(
      entries,
      Arr.findFirst((entry) => pathText(entry.path) === pathText([...path, VERSION_KEY])),
      Option.flatMap(({ pair }) => stringOf(pair.value)),
    );

const miseVersion =
  (entries: readonly TomlEntry[]) =>
  ({ path, pair }: TomlEntry): Option.Option<string> =>
    Option.orElse(stringOf(pair.value), versionEntry(entries, path));

const isNodeTool = ({ path }: TomlEntry): boolean =>
  path.length === TOOL_PATH_LENGTH &&
  Option.exists(Arr.get(path, FIRST), (table) => table === TOOLS_TABLE) &&
  Option.exists(Arr.get(path, SECOND), (tool) => Arr.contains(NODE_TOOLS, tool));

const misePin =
  (entries: readonly TomlEntry[], source: string) =>
  (entry: TomlEntry): readonly Pin[] =>
    pipe(
      miseVersion(entries)(entry),
      Option.map((version): Pin => ({
        line: entry.pair.loc.start.line,
        column: entry.pair.loc.start.column + SECOND,
        text: Str.slice(...entry.pair.range)(source),
        version,
      })),
      Option.toArray,
    );

const misePinsIn = (source: string, entries: readonly TomlEntry[]): readonly Pin[] =>
  pipe(entries, Arr.filter(isNodeTool), Arr.flatMap(misePin(entries, source)));

export const misePins = (source: string): readonly Pin[] =>
  pipe(
    Option.liftThrowable(() => parseTOML(source))(),
    Option.map(tomlEntries),
    Option.map((entries) => misePinsIn(source, entries)),
    Option.getOrElse((): readonly Pin[] => []),
  );
