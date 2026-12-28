import { WILDCARD_CHARACTERS } from "@r_masseater/msch-vocabulary";
import { tomlEntries } from "@r_masseater/msch-workspace/toml-entries";
import { includesAny } from "@r_masseater/quinvaro";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import { parseTOML } from "toml-eslint-parser";
import type { AST } from "toml-eslint-parser";

import type { PathMention } from "./path-mention.ts";

/** @hime5 msch.cargo-paths.member-lists */
const MEMBER_LISTS = ["members", "exclude", "default-members"];

/** @hime5 msch.cargo-paths.dependency-tables */
const DEPENDENCY_TABLES = ["dependencies", "dev-dependencies", "build-dependencies"];

/** @hime5 msch.cargo-paths.workspace-table */
const WORKSPACE = "workspace";

/** @hime5 msch.cargo-paths.patch-table */
const PATCH = "patch";

/** @hime5 msch.cargo-paths.path-key */
const PATH_KEY = "path";

/** @hime5 msch.cargo-paths.patch-depth */
const PATCH_DEPTH = 2;

/** @hime5 msch.cargo-paths.workspace-depth */
const WORKSPACE_DEPTH = 1;

/** @hime5 msch.cargo-paths.member-depth */
const MEMBER_DEPTH = 2;

/** @hime5 msch.cargo-paths.start */
const START = 0;

/** @hime5 msch.cargo-paths.key-separator */
const KEY_SEPARATOR = ".";

/** @hime5 msch.cargo-paths.strip-crate-and-path */
const DROP_CRATE_AND_PATH = 2;

const hasWildcard = includesAny(WILDCARD_CHARACTERS);

const declaresPath = (trail: readonly string[]): boolean =>
  pipe(
    Arr.last(trail),
    Option.exists((name) => Arr.contains(DEPENDENCY_TABLES, name)),
  ) ||
  (trail.length === PATCH_DEPTH &&
    Arr.get(trail, START).pipe(Option.exists((name) => name === PATCH)));

const isMemberList = (path: readonly string[]): boolean =>
  path.length === MEMBER_DEPTH &&
  Arr.get(path, START).pipe(Option.exists((name) => name === WORKSPACE)) &&
  Arr.get(path, WORKSPACE_DEPTH).pipe(Option.exists((key) => Arr.contains(MEMBER_LISTS, key)));

const stringLiterals = (
  elements: readonly AST.TOMLArray["elements"][number][],
): readonly PathMention[] =>
  pipe(
    elements,
    Arr.flatMap((element) => {
      if (element.type !== "TOMLValue" || element.kind !== "string") {
        return [];
      }
      if (Str.isEmpty(element.value) || hasWildcard(element.value)) {
        return [];
      }
      return [
        {
          field: "",
          text: element.value,
          candidates: [element.value],
          index: element.range[START],
        },
      ];
    }),
  );

const mentionOfEntry = (entry: ReturnType<typeof tomlEntries>[number]): readonly PathMention[] => {
  const field = Arr.join(entry.path, KEY_SEPARATOR);
  if (isMemberList(entry.path) && entry.pair.value.type === "TOMLArray") {
    return pipe(
      stringLiterals(entry.pair.value.elements),
      Arr.map((mention): PathMention => ({ ...mention, field })),
    );
  }
  const isPathKey = Arr.last(entry.path).pipe(Option.contains(PATH_KEY));
  if (
    isPathKey &&
    declaresPath(Arr.dropRight(entry.path, DROP_CRATE_AND_PATH)) &&
    entry.pair.value.type === "TOMLValue" &&
    entry.pair.value.kind === "string" &&
    Str.isNonEmpty(entry.pair.value.value)
  ) {
    return [
      {
        field,
        text: entry.pair.value.value,
        candidates: [entry.pair.value.value],
        index: entry.pair.value.range[START],
      },
    ];
  }
  return [];
};

/** @internal */
export const cargoMentions = (source: string): readonly PathMention[] =>
  pipe(
    Option.liftThrowable(() => parseTOML(source))(),
    Option.map(tomlEntries),
    Option.getOrElse((): readonly ReturnType<typeof tomlEntries>[number][] => []),
    Arr.flatMap(mentionOfEntry),
  );
