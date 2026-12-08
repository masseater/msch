import { Array as Arr, HashMap, Option, Schema, pipe } from "effect";
import { parseTOML } from "toml-eslint-parser";
import { parseDocument } from "yaml";

import { tomlSourceComments, yamlSourceComments } from "#/shared/lib/config-comments.ts";
import type { SourceComment } from "#/shared/lib/config-comments.ts";
import { positionOf } from "#/shared/lib/text-position.ts";

/**
 * pnpm workspace sections whose entries change what upstream ships and so need an exit condition.
 * @hime5 msch.deviation-entries.workspace-sections
 */
export const WORKSPACE_SECTIONS = [
  "overrides",
  "patchedDependencies",
  "packageExtensions",
] as const;

/**
 * Cargo manifest table that replaces upstream crates.
 * @hime5 msch.deviation-entries.cargo-patch
 */
const CARGO_PATCH = "patch";

/**
 * Character joining the parts of a TOML key into one entry name.
 * @hime5 msch.deviation-entries.key-separator
 */
const KEY_SEPARATOR = ".";

/**
 * Key depth of a patch source table, beyond which a table is itself one patched crate.
 * @hime5 msch.deviation-entries.patch-source-depth
 */
const PATCH_SOURCE_DEPTH = 2;

/**
 * Config sections that hold a deviation from upstream: the pnpm workspace sections and the Cargo
 * patch table.
 * @hime5 msch.deviation-entries.sections
 */
const SECTIONS = [...WORKSPACE_SECTIONS, CARGO_PATCH] as const;

/** Config section that holds a deviation from upstream. */
export type Section = (typeof SECTIONS)[number];

/** One override, patch or extension of an upstream package, with where it is written. */
export interface DeviationEntry {
  readonly section: Section;
  readonly key: string;
  readonly index: number;
  readonly line: number;
}

/** A config comment with the line it sits on, used to find the note next to an entry. */
export interface LineComment extends SourceComment {
  readonly line: number;
}

/** The deviations from upstream in a config file and its comments. */
export interface Deviations {
  readonly entries: readonly DeviationEntry[];
  readonly comments: readonly LineComment[];
}

/**
 * Result for a config file that cannot be parsed, holding no entries or comments.
 * @hime5 msch.deviation-entries.none
 */
const NONE: Deviations = { entries: [], comments: [] };

/** Schema of a YAML map key, which may be text or a number. */
const KeyValue = Schema.Union([Schema.String, Schema.Finite]);

/** Schema of a node's offset range in the source. */
const Positions = Schema.Array(Schema.Finite);

/** Schema of a YAML map key with its value and range. */
const YamlKey = Schema.Struct({ value: KeyValue, range: Positions });

/** Schema of a YAML map section, read for its keys. */
const YamlMap = Schema.Struct({ items: Schema.Array(Schema.Struct({ key: YamlKey })) });

/** Schema of one part of a TOML key, bare or quoted. */
const KeyPart = Schema.Union([
  Schema.Struct({ type: Schema.Literal("TOMLBare"), name: Schema.String }),
  Schema.Struct({ type: Schema.Literal("TOMLQuoted"), value: Schema.String }),
]);

/**
 * Schema fields giving a TOML node's offsets and starting line.
 * @hime5 msch.deviation-entries.located
 */
const Located = {
  range: Schema.Array(Schema.Finite),
  loc: Schema.Struct({ start: Schema.Struct({ line: Schema.Finite }) }),
};

/** Schema of a TOML key and value pair. */
const TomlKeyValue = Schema.Struct({
  ...Located,
  type: Schema.Literal("TOMLKeyValue"),
  key: Schema.Struct({ keys: Schema.Array(KeyPart) }),
});

/** Schema of a TOML table with its resolved key and pairs. */
const TomlTable = Schema.Struct({
  ...Located,
  type: Schema.Literal("TOMLTable"),
  resolvedKey: Schema.Array(Schema.Union([Schema.String, Schema.Finite])),
  body: Schema.Array(TomlKeyValue),
});

/** Schema of a top-level TOML table or pair. */
const TomlNode = Schema.Union([TomlTable, TomlKeyValue]);

/** Schema of the parsed TOML document body. */
const TomlTop = Schema.Array(Schema.Struct({ body: Schema.Array(TomlNode) }));

/** A decoded TOML table. */
type TomlTableType = typeof TomlTable.Type;

/** A decoded part of a TOML key. */
type KeyPartType = typeof KeyPart.Type;

/** Reads a YAML section node as a map, if it is one. */
const decodeYamlMap = Schema.decodeUnknownOption(YamlMap);

/** Reads the parsed TOML document, if it has the expected shape. */
const decodeTomlTop = Schema.decodeUnknownOption(TomlTop);

/**
 * Position of the first element, such as the start of a range or the first key part.
 * @hime5 msch.deviation-entries.first
 */
const FIRST = 0;

/** Attaches to each comment the line it sits on. */
const lineComments = (source: string, comments: readonly SourceComment[]): readonly LineComment[] =>
  pipe(
    comments,
    Arr.map((comment) => ({ ...comment, line: positionOf(source)(comment.index).line })),
  );

/** Takes the start offset of a node's range. */
const startOf = (range: readonly number[]): number =>
  Option.getOrElse(Arr.get(range, FIRST), () => FIRST);

/** Lists the entries of one pnpm workspace section with their positions. */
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

/** Reads the overrides, patches and extensions of a pnpm workspace manifest and its comments. */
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

/** Reads the text of a TOML key part, bare or quoted. */
const partName = (part: KeyPartType): string => {
  if (part.type === "TOMLBare") {
    return part.name;
  }
  return part.value;
};

/** Lists the crates a Cargo patch table replaces, as one entry per crate. */
const patchEntries = (table: TomlTableType): readonly DeviationEntry[] => {
  const tableKey = pipe(table.resolvedKey, Arr.map(String));
  if (!Option.exists(Arr.get(tableKey, FIRST), (part) => part === CARGO_PATCH)) {
    return [];
  }
  if (tableKey.length > PATCH_SOURCE_DEPTH) {
    return [
      {
        section: CARGO_PATCH,
        key: Arr.join(tableKey, KEY_SEPARATOR),
        index: startOf(table.range),
        line: table.loc.start.line,
      },
    ];
  }
  return pipe(
    table.body,
    Arr.map((value) => ({
      section: CARGO_PATCH,
      key: Arr.join([...tableKey, ...pipe(value.key.keys, Arr.map(partName))], KEY_SEPARATOR),
      index: startOf(value.range),
      line: value.loc.start.line,
    })),
  );
};

/** Tells whether a TOML node is a table. */
const isTable = (node: TomlTableType | typeof TomlKeyValue.Type): node is TomlTableType =>
  node.type === "TOMLTable";

/** Reads the patched crates of a Cargo manifest and its comments. */
export const cargoDeviations = (source: string): Deviations =>
  pipe(
    Option.liftThrowable(() => parseTOML(source).body)(),
    Option.flatMap(decodeTomlTop),
    Option.match({
      onNone: () => NONE,
      onSome: (tops) => ({
        entries: pipe(
          tops,
          Arr.flatMap(({ body }) => body),
          Arr.filter(isTable),
          Arr.flatMap(patchEntries),
        ),
        comments: lineComments(source, tomlSourceComments(source)),
      }),
    }),
  );

/** Indexes comments by their line, to look up the note on an entry's line. */
export const commentsByLine = (
  comments: readonly LineComment[],
): HashMap.HashMap<number, LineComment> =>
  HashMap.fromIterable(
    pipe(
      comments,
      Arr.map((comment) => [comment.line, comment] as const),
    ),
  );
