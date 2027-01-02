import { TOML_EXTENSION } from "@r_masseater/msch-vocabulary";
import { isToolVersions } from "@r_masseater/msch-workspace/scanned-files";
import { keyName as tomlKeyName, readTomlProgram } from "@r_masseater/msch-workspace/toml-entries";
import type { tomlEntries } from "@r_masseater/msch-workspace/toml-entries";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import { extname } from "pathe";

import {
  argvMatchesAt,
  commandValueMatches,
  placeholderWordsOf,
  runArrayMatches,
  shellLaunchMatches,
} from "./banned-matchers.ts";
import type { BannedMatcher, CommandMatch, RunArrayItem } from "./banned-matchers.ts";

export const isTomlFile = (name: string): boolean => extname(name) === TOML_EXTENSION;

/** @hime5 msch.banned-toml.start */
const START = 0;

/** @hime5 msch.banned-toml.tail */
const TAIL = 1;

/** @hime5 msch.banned-toml.step */
const STEP = 1;

/** @hime5 msch.banned-toml.tool-key */
const TOOL_KEY = 1;

/** @hime5 msch.banned-toml.key-sep */
const KEY_SEP = "\0";

type TomlProgramNode = Option.Option.Value<ReturnType<typeof readTomlProgram>>;
type TomlKeyValueNode = ReturnType<typeof tomlEntries>[number]["pair"];
type TomlValueNode = TomlKeyValueNode["value"];
type TomlTableNode = TomlProgramNode["body"][number]["body"][number];

const tomlStringValue = (node: TomlValueNode): Option.Option<string> => {
  if (node.type === "TOMLValue" && Str.isString(node.value)) {
    return Option.some(node.value);
  }
  return Option.none();
};

const tomlArrayStrings = (node: TomlValueNode): readonly string[] => {
  if (node.type !== "TOMLArray") {
    return [];
  }
  return Option.getOrElse(
    placeholderWordsOf(node.elements, tomlStringValue),
    (): readonly string[] => [],
  );
};

const tomlNonScalarRunItem = (
  element: TomlValueNode,
  collect: (nested: TomlValueNode, index: number) => readonly CommandMatch[],
): RunArrayItem => {
  if (element.type === "TOMLArray") {
    return { kind: "other", matches: collect(element, element.range[START]) };
  }
  return { kind: "other", matches: [] };
};

const tomlRunMatches = (
  value: TomlValueNode,
  index: number,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const direct = tomlStringValue(value);
  if (Option.isSome(direct)) {
    return shellLaunchMatches(direct.value, index, matcher);
  }
  if (value.type !== "TOMLArray") {
    return [];
  }
  const collect = (nested: TomlValueNode, nestedAt: number): readonly CommandMatch[] =>
    tomlRunMatches(nested, nestedAt, matcher);
  const items = pipe(
    value.elements,
    Arr.map((element): RunArrayItem =>
      Option.match(tomlStringValue(element), {
        onNone: (): RunArrayItem => tomlNonScalarRunItem(element, collect),
        onSome: (text): RunArrayItem => ({ kind: "scalar", text, index: element.range[START] }),
      }),
    ),
  );
  return runArrayMatches(items, index, matcher);
};

/** @hime5 msch.banned-toml.walk-context */
interface TomlWalkContext {
  readonly toolFile: boolean;
  readonly prefix: readonly string[];
  readonly argsByPrefix: ReadonlyMap<string, readonly string[]>;
  readonly recordTool: (name: string) => boolean;
  readonly matcher: BannedMatcher;
}

const keyPrefix = (parts: readonly string[]): string =>
  Arr.join(Arr.dropRight(parts, TAIL), KEY_SEP);

const tomlArgsByPrefix = (
  pairs: readonly TomlKeyValueNode[],
): ReadonlyMap<string, readonly string[]> => {
  const map = new Map<string, readonly string[]>();
  for (const pair of pairs) {
    const keys = pipe(pair.key.keys, Arr.map(tomlKeyName));
    if (Option.contains(Arr.last(keys), "args")) {
      map.getOrInsertComputed(keyPrefix(keys), () => tomlArrayStrings(pair.value));
    }
  }
  return map;
};

const tomlCommandMatches = (
  value: TomlValueNode,
  target: { readonly index: number; readonly siblingArgs: readonly string[] },
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const direct = tomlStringValue(value);
  if (Option.isSome(direct)) {
    if (Arr.isReadonlyArrayNonEmpty(target.siblingArgs)) {
      return argvMatchesAt([direct.value, ...target.siblingArgs], target.index, matcher);
    }
    return commandValueMatches(direct.value, target.index, matcher);
  }
  const words = tomlArrayStrings(value);
  if (!Arr.isReadonlyArrayNonEmpty(words)) {
    return [];
  }
  return argvMatchesAt([...words, ...target.siblingArgs], target.index, matcher);
};

const recordToolMatch = (
  path: readonly string[],
  index: number,
  context: TomlWalkContext,
): readonly CommandMatch[] => {
  if (!context.toolFile || !Option.contains(Arr.head(path), "tools") || path.length < STEP + STEP) {
    return [];
  }
  return pipe(
    Arr.get(path, TOOL_KEY),
    Option.filter((name) => context.matcher.isBannedToolName(name) && context.recordTool(name)),
    Option.map((command): CommandMatch => ({ index, command })),
    Option.toArray,
  );
};

const tomlOwnMatches = (
  pair: TomlKeyValueNode,
  path: readonly string[],
  context: TomlWalkContext,
): readonly CommandMatch[] => {
  const index = pair.range[START];
  const toolMatch = recordToolMatch(path, index, context);
  const keys = pipe(pair.key.keys, Arr.map(tomlKeyName));
  const last = Arr.last(keys);
  const siblingArgs = context.argsByPrefix.get(keyPrefix(keys)) ?? [];
  if (Option.contains(last, "command") || Option.contains(last, "entrypoint")) {
    return [
      ...toolMatch,
      ...tomlCommandMatches(pair.value, { index, siblingArgs }, context.matcher),
    ];
  }
  if (Option.contains(last, "run")) {
    return [...toolMatch, ...tomlRunMatches(pair.value, index, context.matcher)];
  }
  return toolMatch;
};

const visitTomlValue = (
  node: TomlValueNode,
  path: readonly string[],
  context: TomlWalkContext,
): readonly CommandMatch[] => {
  if (node.type === "TOMLInlineTable") {
    const nextContext: TomlWalkContext = {
      ...context,
      prefix: path,
      argsByPrefix: tomlArgsByPrefix(node.body),
    };
    return pipe(
      node.body,
      Arr.flatMap((pair) => {
        const pairPath = [...path, ...pipe(pair.key.keys, Arr.map(tomlKeyName))];
        return [
          ...tomlOwnMatches(pair, pairPath, nextContext),
          ...visitTomlValue(pair.value, pairPath, nextContext),
        ];
      }),
    );
  }
  if (node.type === "TOMLArray") {
    return pipe(
      node.elements,
      Arr.flatMap((element) =>
        visitTomlValue(element, path, { ...context, argsByPrefix: new Map() }),
      ),
    );
  }
  return [];
};

const visitTomlItem = (item: TomlTableNode, context: TomlWalkContext): readonly CommandMatch[] => {
  if (item.type === "TOMLTable") {
    const prefix = pipe(item.resolvedKey, Arr.map(String));
    const tableTool = recordToolMatch(prefix, item.key.range[START], context);
    const nextContext: TomlWalkContext = {
      ...context,
      prefix,
      argsByPrefix: tomlArgsByPrefix(item.body),
    };
    const bodyMatches = pipe(
      item.body,
      Arr.flatMap((pair) => {
        const pairPath = [...prefix, ...pipe(pair.key.keys, Arr.map(tomlKeyName))];
        return [
          ...tomlOwnMatches(pair, pairPath, nextContext),
          ...visitTomlValue(pair.value, pairPath, nextContext),
        ];
      }),
    );
    return [...tableTool, ...bodyMatches];
  }
  const pairPath = [...context.prefix, ...pipe(item.key.keys, Arr.map(tomlKeyName))];
  return [
    ...tomlOwnMatches(item, pairPath, context),
    ...visitTomlValue(item.value, pairPath, context),
  ];
};

export const tomlMatches = (
  entry: { readonly name: string; readonly file: string },
  source: string,
  matcher: BannedMatcher,
): readonly CommandMatch[] =>
  pipe(
    readTomlProgram(source),
    Option.map((program) => {
      const seenTools = new Set<string>();
      const recordTool = (name: string): boolean => {
        if (seenTools.has(name)) {
          return false;
        }
        seenTools.add(name);
        return true;
      };
      return pipe(
        program.body,
        Arr.flatMap((top) => {
          const topPairs = pipe(
            top.body,
            Arr.filter((item): item is TomlKeyValueNode => item.type === "TOMLKeyValue"),
          );
          const context: TomlWalkContext = {
            toolFile: isToolVersions(entry),
            prefix: [],
            argsByPrefix: tomlArgsByPrefix(topPairs),
            recordTool,
            matcher,
          };
          return pipe(
            top.body,
            Arr.flatMap((item) => visitTomlItem(item, context)),
          );
        }),
      );
    }),
    Option.getOrElse((): readonly CommandMatch[] => []),
  );
