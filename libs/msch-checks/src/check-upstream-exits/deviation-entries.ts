import { DEVIATION_SECTION as SECTION, WORKSPACE_SECTIONS } from "@r_masseater/msch-vocabulary";
import {
  tomlSourceComments,
  yamlSourceComments,
} from "@r_masseater/msch-workspace/config-comments";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import { tomlEntries, tomlTables } from "@r_masseater/msch-workspace/toml-entries";
import { Array as Arr, HashMap, Option, Schema, pipe } from "effect";
import type { AST } from "toml-eslint-parser";
import { parseTOML } from "toml-eslint-parser";
import { parseDocument } from "yaml";

type SourceComment = ReturnType<typeof tomlSourceComments>[number];

/** @hime5 msch.deviation-entries.key-separator */
const KEY_SEPARATOR = ".";

/** @hime5 msch.deviation-entries.patch-source-depth */
const PATCH_SOURCE_DEPTH = 2;

/** @hime5 msch.deviation-entries.package-section */
const PACKAGE_SECTION = "package";

/** @hime5 msch.deviation-entries.name-key */
const NAME_KEY = "name";

/** @hime5 msch.deviation-entries.version-key */
const VERSION_KEY = "version";

/** @hime5 msch.deviation-entries.single-key */
const SINGLE_KEY = 1;

const SECTIONS = [...WORKSPACE_SECTIONS, SECTION.patch] as const;

export type Section = (typeof SECTIONS)[number];

/** @hime5 msch.deviation-entries.deviation-entry */
export interface DeviationEntry {
  readonly section: Section;
  readonly key: string;
  readonly index: number;
  readonly line: number;
}

/** @hime5 msch.deviation-entries.line-comment */
export interface LineComment extends SourceComment {
  readonly line: number;
}

/** @hime5 msch.deviation-entries.deviations */
export interface Deviations {
  readonly entries: readonly DeviationEntry[];
  readonly comments: readonly LineComment[];
}

/** @hime5 msch.deviation-entries.none */
const NONE: Deviations = { entries: [], comments: [] };

/** @hime5 msch.deviation-entries.key-value */
const KeyValue = Schema.Union([Schema.String, Schema.Finite]);

/** @hime5 msch.deviation-entries.positions */
const Positions = Schema.Array(Schema.Finite);

/** @hime5 msch.deviation-entries.yaml-key */
const YamlKey = Schema.Struct({ value: KeyValue, range: Positions });

/** @hime5 msch.deviation-entries.yaml-map */
const YamlMap = Schema.Struct({ items: Schema.Array(Schema.Struct({ key: YamlKey })) });

/** @hime5 msch.deviation-entries.key-part */
const KeyPart = Schema.Union([
  Schema.Struct({ type: Schema.Literal("TOMLBare"), name: Schema.String }),
  Schema.Struct({ type: Schema.Literal("TOMLQuoted"), value: Schema.String }),
]);

type KeyPartType = typeof KeyPart.Type;

const decodeYamlMap = Schema.decodeUnknownOption(YamlMap);

/** @hime5 msch.deviation-entries.first */
const FIRST = 0;

const lineComments = (source: string, comments: readonly SourceComment[]): readonly LineComment[] =>
  pipe(
    comments,
    Arr.map((comment) => ({ ...comment, line: positionOf(source)(comment.index).line })),
  );

const startOf = (range: readonly number[]): number =>
  Option.getOrElse(Arr.get(range, FIRST), () => FIRST);

const sectionEntries =
  (source: string, sectionNode: (section: string) => unknown) =>
  (section: (typeof WORKSPACE_SECTIONS)[number]): readonly DeviationEntry[] =>
    pipe(
      decodeYamlMap(sectionNode(section)),
      Option.match({
        onNone: () => [],
        onSome: ({ items }) =>
          pipe(
            items,
            Arr.map(({ key }) => {
              const index = startOf(key.range);
              return {
                section,
                key: String(key.value),
                index,
                line: positionOf(source)(index).line,
              };
            }),
          ),
      }),
    );

export const workspaceDeviations = (source: string): Deviations => {
  const document = parseDocument(source);
  if (Arr.isReadonlyArrayNonEmpty(document.errors)) {
    return NONE;
  }
  const sectionNode = (section: string): unknown => document.get(section, true);
  return {
    entries: pipe(WORKSPACE_SECTIONS, Arr.flatMap(sectionEntries(source, sectionNode))),
    comments: lineComments(source, yamlSourceComments(source)),
  };
};

const partName = (part: KeyPartType): string => {
  if (part.type === "TOMLBare") {
    return part.name;
  }
  return part.value;
};

const entryPatchKey = (path: readonly string[]): Option.Option<readonly string[]> => {
  if (!Option.exists(Arr.get(path, FIRST), (part) => part === SECTION.patch)) {
    return Option.none();
  }
  if (path.length <= PATCH_SOURCE_DEPTH) {
    return Option.none();
  }
  return Option.some(Arr.take(path, PATCH_SOURCE_DEPTH + SINGLE_KEY));
};

const tablePatchEntry = (table: AST.TOMLTable): Option.Option<DeviationEntry> => {
  const tableKey = pipe(table.resolvedKey, Arr.map(String));
  if (
    !Option.exists(Arr.get(tableKey, FIRST), (part) => part === SECTION.patch) ||
    tableKey.length <= PATCH_SOURCE_DEPTH
  ) {
    return Option.none();
  }
  return Option.some({
    section: SECTION.patch,
    key: Arr.join(Arr.take(tableKey, PATCH_SOURCE_DEPTH + SINGLE_KEY), KEY_SEPARATOR),
    index: startOf(table.range),
    line: table.loc.start.line,
  });
};

const dedupeByKey = (entries: readonly DeviationEntry[]): readonly DeviationEntry[] => {
  const seen = new Set<string>();
  const kept: DeviationEntry[] = [];
  for (const entry of entries) {
    if (!seen.has(entry.key)) {
      seen.add(entry.key);
      kept.push(entry);
    }
  }
  return kept;
};

const patchEntriesOfProgram = (program: AST.TOMLProgram): readonly DeviationEntry[] => {
  const fromTables = pipe(tomlTables(program), Arr.map(tablePatchEntry), Arr.getSomes);
  const fromEntries = pipe(
    tomlEntries(program),
    Arr.flatMap((entry) =>
      pipe(
        entryPatchKey(entry.path),
        Option.map((keyParts): DeviationEntry => ({
          section: SECTION.patch,
          key: Arr.join(keyParts, KEY_SEPARATOR),
          index: startOf(entry.pair.range),
          line: entry.pair.loc.start.line,
        })),
        Option.toArray,
      ),
    ),
  );
  return dedupeByKey([...fromTables, ...fromEntries]);
};

export const cargoDeviations = (source: string): Deviations =>
  pipe(
    Option.liftThrowable(() => parseTOML(source))(),
    Option.match({
      onNone: () => NONE,
      onSome: (program) => ({
        entries: patchEntriesOfProgram(program),
        comments: lineComments(source, tomlSourceComments(source)),
      }),
    }),
  );

const singleKeyName = (node: AST.TOMLKeyValue): Option.Option<string> => {
  if (node.key.keys.length !== SINGLE_KEY) {
    return Option.none();
  }
  return pipe(Arr.get(node.key.keys, FIRST), Option.map(partName));
};

const stringValueOf = (node: AST.TOMLKeyValue): Option.Option<string> => {
  if (node.value.type !== "TOMLValue" || node.value.kind !== "string") {
    return Option.none();
  }
  return Option.some(node.value.value);
};

const stringFieldOf = (table: AST.TOMLTable, field: string): Option.Option<string> =>
  pipe(
    table.body,
    Arr.findFirst((entry) => Option.exists(singleKeyName(entry), (name) => name === field)),
    Option.flatMap(stringValueOf),
  );

const lockedCratePairOf = (table: AST.TOMLTable): Option.Option<readonly [string, string]> => {
  if (table.resolvedKey[FIRST] !== PACKAGE_SECTION) {
    return Option.none();
  }
  return Option.all([stringFieldOf(table, NAME_KEY), stringFieldOf(table, VERSION_KEY)]);
};

export const lockedCratePairs = (source: string): readonly (readonly [string, string])[] =>
  pipe(
    Option.liftThrowable(() => parseTOML(source))(),
    Option.match({
      onNone: (): readonly (readonly [string, string])[] => [],
      onSome: (program) => pipe(tomlTables(program), Arr.map(lockedCratePairOf), Arr.getSomes),
    }),
  );

export const commentsByLine = (
  comments: readonly LineComment[],
): HashMap.HashMap<number, LineComment> =>
  HashMap.fromIterable(
    pipe(
      comments,
      Arr.map((comment) => [comment.line, comment] as const),
    ),
  );
