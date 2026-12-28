import { isToolVersions } from "@r_masseater/msch-workspace/scanned-files";
import { keyName as tomlKeyName, readTomlProgram } from "@r_masseater/msch-workspace/toml-entries";
import type { tomlEntries } from "@r_masseater/msch-workspace/toml-entries";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { argvMatchesAt, commandValueMatches, shellLaunchMatches } from "./banned-native.ts";
import type { BannedMatcher, CommandMatch } from "./banned-native.ts";

/** @hime5 msch.banned-toml.start */
const START = 0;

/** @hime5 msch.banned-toml.next */
const NEXT = 1;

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
  const hasString = pipe(
    node.elements,
    Arr.some((item) => Option.isSome(tomlStringValue(item))),
  );
  if (!hasString) {
    return [];
  }
  return pipe(
    node.elements,
    Arr.map((item) => Option.getOrElse(tomlStringValue(item), () => "_")),
  );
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
  return argvMatchesAt(tomlArrayStrings(value), index, matcher);
};

/** @hime5 msch.banned-toml.walk-context */
interface TomlWalkContext {
  readonly toolFile: boolean;
  readonly prefix: readonly string[];
  readonly siblingArgs: readonly string[];
  readonly matcher: BannedMatcher;
}

const tomlCommandMatches = (
  value: TomlValueNode,
  index: number,
  context: TomlWalkContext,
): readonly CommandMatch[] => {
  const direct = tomlStringValue(value);
  if (Option.isSome(direct)) {
    if (Arr.isReadonlyArrayNonEmpty(context.siblingArgs)) {
      return argvMatchesAt([direct.value, ...context.siblingArgs], index, context.matcher);
    }
    return commandValueMatches(direct.value, index, context.matcher);
  }
  const words = tomlArrayStrings(value);
  if (!Arr.isReadonlyArrayNonEmpty(words)) {
    return [];
  }
  return argvMatchesAt([...words, ...context.siblingArgs], index, context.matcher);
};

const isArgsPair = (pair: TomlKeyValueNode): boolean => {
  const keys = pipe(pair.key.keys, Arr.map(tomlKeyName));
  return Option.contains(Arr.last(keys), "args");
};

const tomlSiblingArgs = (pairs: readonly TomlKeyValueNode[]): readonly string[] =>
  pipe(
    pairs,
    Arr.findFirst(isArgsPair),
    Option.map((pair) => tomlArrayStrings(pair.value)),
    Option.getOrElse((): readonly string[] => []),
  );

const tomlOwnMatches = (
  pair: TomlKeyValueNode,
  path: readonly string[],
  context: TomlWalkContext,
): readonly CommandMatch[] => {
  const index = pair.range[START];
  if (context.toolFile && Option.contains(Arr.head(path), "tools") && path.length >= NEXT + NEXT) {
    return pipe(
      Arr.get(path, NEXT),
      Option.filter(context.matcher.isBannedToolName),
      Option.map((command): CommandMatch => ({ index, command })),
      Option.toArray,
    );
  }
  const last = Arr.last(path);
  if (Option.contains(last, "command") || Option.contains(last, "entrypoint")) {
    return tomlCommandMatches(pair.value, index, context);
  }
  if (Option.contains(last, "run")) {
    return tomlRunMatches(pair.value, index, context.matcher);
  }
  return [];
};

const visitTomlValue = (
  node: TomlValueNode,
  path: readonly string[],
  context: TomlWalkContext,
): readonly CommandMatch[] => {
  if (node.type === "TOMLInlineTable") {
    const args = tomlSiblingArgs(node.body);
    return pipe(
      node.body,
      Arr.flatMap((pair) => {
        const pairPath = [...path, ...pipe(pair.key.keys, Arr.map(tomlKeyName))];
        const nextContext = { ...context, prefix: path, siblingArgs: args };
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
      Arr.flatMap((element) => visitTomlValue(element, path, { ...context, siblingArgs: [] })),
    );
  }
  return [];
};

const visitTomlItem = (item: TomlTableNode, context: TomlWalkContext): readonly CommandMatch[] => {
  if (item.type === "TOMLTable") {
    const prefix = pipe(item.resolvedKey, Arr.map(String));
    const args = tomlSiblingArgs(item.body);
    const nextContext = { ...context, prefix, siblingArgs: args };
    return pipe(
      item.body,
      Arr.flatMap((pair) => {
        const pairPath = [...prefix, ...pipe(pair.key.keys, Arr.map(tomlKeyName))];
        return [
          ...tomlOwnMatches(pair, pairPath, nextContext),
          ...visitTomlValue(pair.value, pairPath, nextContext),
        ];
      }),
    );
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
    Option.map((program) =>
      pipe(
        program.body,
        Arr.flatMap((top) => {
          const topPairs = pipe(
            top.body,
            Arr.filter((item): item is TomlKeyValueNode => item.type === "TOMLKeyValue"),
          );
          const context: TomlWalkContext = {
            toolFile: isToolVersions(entry),
            prefix: [],
            siblingArgs: tomlSiblingArgs(topPairs),
            matcher,
          };
          return pipe(
            top.body,
            Arr.flatMap((item) => visitTomlItem(item, context)),
          );
        }),
      ),
    ),
    Option.getOrElse((): readonly CommandMatch[] => []),
  );
