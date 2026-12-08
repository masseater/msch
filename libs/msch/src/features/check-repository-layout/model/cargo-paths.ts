import { Array as Arr, Option, Record as Rec, Schema, String as Str, pipe } from "effect";
import { getStaticTOMLValue, parseTOML } from "toml-eslint-parser";

import { indexOfText } from "./path-mention.ts";
import type { PathMention } from "./path-mention.ts";

/**
 * Workspace keys of Cargo.toml that list member crate paths.
 * @hime5 msch.cargo-paths.member-lists
 */
const MEMBER_LISTS = ["members", "exclude", "default-members"];

/**
 * Cargo tables whose entries may point at a crate by path.
 * @hime5 msch.cargo-paths.dependency-tables
 */
const DEPENDENCY_TABLES = ["dependencies", "dev-dependencies", "build-dependencies"];

/**
 * Cargo.toml table that holds the member lists.
 * @hime5 msch.cargo-paths.workspace-table
 */
const WORKSPACE = "workspace";

/**
 * Cargo.toml table that overrides crates, possibly with local paths.
 * @hime5 msch.cargo-paths.patch-table
 */
const PATCH = "patch";

/**
 * Nesting of a patched crate entry under the patch table and its registry.
 * @hime5 msch.cargo-paths.patch-depth
 */
const PATCH_DEPTH = 2;

/**
 * Nesting of member lists directly under the workspace table.
 * @hime5 msch.cargo-paths.workspace-depth
 */
const WORKSPACE_DEPTH = 1;

/**
 * Index of the top-level table in a key trail.
 * @hime5 msch.cargo-paths.start
 */
const START = 0;

/**
 * Glob characters marking a member pattern that is not one path.
 * @hime5 msch.cargo-paths.wildcard
 */
const WILDCARD = /[*?[]/u;

/**
 * Joins table keys into the dotted field name a mention reports.
 * @hime5 msch.cargo-paths.key-separator
 */
const KEY_SEPARATOR = ".";

/** Reads a TOML value as a table. */
const decodeTable = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown));

/** Reads a TOML value as a list of strings. */
const decodeStrings = Schema.decodeUnknownOption(Schema.Array(Schema.String));

/** Reads a dependency entry that names a local path. */
const decodePath = Schema.decodeUnknownOption(Schema.Struct({ path: Schema.String }));

/** Path a manifest names, with the dotted field it appears under. */
interface NamedPath {
  readonly field: string;
  readonly target: string;
}

/** Tells whether entries under a key trail are dependencies or patches that may name a path. */
const declaresPath = (trail: readonly string[]): boolean =>
  pipe(
    Arr.last(trail),
    Option.exists((name) => Arr.contains(DEPENDENCY_TABLES, name)),
  ) ||
  (trail.length === PATCH_DEPTH &&
    Arr.get(trail, START).pipe(Option.exists((name) => name === PATCH)));

/** Tells whether a key is a member list of the workspace table. */
const listsMembers = (trail: readonly string[], key: string): boolean =>
  trail.length === WORKSPACE_DEPTH &&
  Arr.get(trail, START).pipe(Option.exists((name) => name === WORKSPACE)) &&
  Arr.contains(MEMBER_LISTS, key);

/** Paths named by one key: literal workspace members or a dependency's path. */
const namedPaths = (
  trail: readonly string[],
  key: string,
  value: unknown,
): readonly NamedPath[] => {
  const field = Arr.join([...trail, key], KEY_SEPARATOR);
  if (listsMembers(trail, key)) {
    return pipe(
      decodeStrings(value),
      Option.getOrElse((): readonly string[] => []),
      Arr.filter((member) => !WILDCARD.test(member)),
      Arr.map((member) => ({ field, target: member })),
    );
  }
  if (declaresPath(trail)) {
    return pipe(
      decodePath(value),
      Option.toArray,
      Arr.map(({ path }) => ({ field: `${field}${KEY_SEPARATOR}path`, target: path })),
    );
  }
  return [];
};

/** Walks a TOML table recursively, collecting every path it names. */
const pathsIn =
  (trail: readonly string[]) =>
  (value: unknown): readonly NamedPath[] =>
    pipe(
      decodeTable(value),
      Option.map(Rec.toEntries),
      Option.getOrElse((): readonly (readonly [string, unknown])[] => []),
      Arr.flatMap(([key, child]) => [
        ...namedPaths(trail, key, child),
        ...pathsIn([...trail, key])(child),
      ]),
    );

/**
 * Paths a Cargo.toml points at, so the layout check can verify each one exists.
 * @internal
 */
export const cargoMentions = (source: string): readonly PathMention[] =>
  pipe(
    Option.liftThrowable(() => getStaticTOMLValue(parseTOML(source)))(),
    Option.toArray,
    Arr.flatMap(pathsIn([])),
    Arr.filter(({ target }) => Str.isNonEmpty(target)),
    Arr.map(({ field, target }) => ({
      field,
      text: target,
      candidates: [target],
      index: indexOfText(source)(target),
    })),
  );
