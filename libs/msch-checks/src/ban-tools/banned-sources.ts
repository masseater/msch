import { YAML_EXTENSIONS } from "@r_masseater/msch-vocabulary";
import { isJsonExtension, isToolVersions } from "@r_masseater/msch-workspace/scanned-files";
import { launchesIn } from "@r_masseater/msch-workspace/shell-launches";
import { readTomlProgram, tomlEntries } from "@r_masseater/msch-workspace/toml-entries";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { extname } from "pathe";
import { isMap, isPair, isSeq, parseAllDocuments } from "yaml";

import { isConfigSource } from "#/check-placement/index.ts";

import {
  argvMatchesAt,
  containerfileMatches,
  isContainerfile,
  isNativeFile,
  launchMatchesAt,
  nativeMatchesIn,
  scalarText,
  shellLaunchMatches,
} from "./banned-native.ts";
import type { BannedMatcher, CommandMatch } from "./banned-native.ts";
import { isJsFile, jsMatchesIn, jsonMatchesIn } from "./banned-scripts.ts";

export type { BannedMatcher } from "./banned-native.ts";

/** @hime5 msch.banned-sources.start */
const START = 0;

/** @hime5 msch.banned-sources.next */
const NEXT = 1;

/** @hime5 msch.banned-sources.comment */
const HASH = "#";

const seqStrings = (node: unknown): Option.Option<readonly string[]> => {
  if (!isSeq(node)) {
    return Option.none();
  }
  return pipe(
    node.items,
    Arr.map((item) =>
      pipe(
        scalarText(item),
        Option.map(({ text }) => text),
      ),
    ),
    Arr.getSomes,
    Option.liftPredicate(Arr.isReadonlyArrayNonEmpty),
  );
};

const commandValueMatches = (
  value: string,
  index: number,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  if (matcher.isBannedProgram(value)) {
    return [{ index, command: value }];
  }
  return launchMatchesAt(value, index, matcher);
};

/** @hime5 msch.banned-sources.pair-info */
interface PairInfo {
  readonly key: string;
  readonly value: Option.Option<string>;
  readonly keyAt: number;
  readonly valueAt: number;
  readonly rawValue: unknown;
}

const commandNodeMatches = (
  { value, keyAt, valueAt, rawValue }: PairInfo,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  if (Option.isSome(value)) {
    return commandValueMatches(value.value, valueAt, matcher);
  }
  return pipe(
    seqStrings(rawValue),
    Option.match({
      onNone: (): readonly CommandMatch[] => [],
      onSome: (words) => argvMatchesAt(words, keyAt, matcher),
    }),
  );
};

const pairInfoOf = (node: { readonly key: unknown; readonly value: unknown }): PairInfo => {
  const keyText = scalarText(node.key);
  const valText = scalarText(node.value);
  const keyAt = Option.match(keyText, { onNone: () => START, onSome: ({ index }) => index });
  const valueAt = Option.match(valText, { onNone: () => keyAt, onSome: ({ index }) => index });
  return {
    key: Option.match(keyText, { onNone: () => "", onSome: ({ text }) => text }),
    value: valText.pipe(Option.map(({ text }) => text)),
    keyAt,
    valueAt,
    rawValue: node.value,
  };
};

const walkPairs =
  (onPair: (info: PairInfo) => readonly CommandMatch[]) =>
  (node: unknown): readonly CommandMatch[] => {
    if (isPair(node)) {
      return onPair(pairInfoOf(node));
    }
    if (isMap(node) || isSeq(node)) {
      return pipe(node.items, Arr.flatMap(walkPairs(onPair)));
    }
    return [];
  };

const yamlRunValueMatches = (
  value: unknown,
  matcher: BannedMatcher,
  visit: (node: unknown) => readonly CommandMatch[],
): readonly CommandMatch[] => {
  const scalar = scalarText(value);
  if (Option.isSome(scalar)) {
    return shellLaunchMatches(scalar.value.text, scalar.value.index, matcher);
  }
  if (isSeq(value)) {
    return pipe(
      value.items,
      Arr.flatMap((item) => yamlRunValueMatches(item, matcher, visit)),
    );
  }
  return visit(value);
};

const usesOwnMatches = (info: PairInfo, matcher: BannedMatcher): readonly CommandMatch[] => {
  if (Option.isSome(info.value) && matcher.isBannedAction(info.value.value)) {
    return [{ index: info.keyAt, command: info.value.value }];
  }
  return [];
};

const yamlMatches = (source: string, matcher: BannedMatcher): readonly CommandMatch[] => {
  const visit: (node: unknown) => readonly CommandMatch[] = walkPairs((info) => {
    if (info.key === "uses") {
      return [...usesOwnMatches(info, matcher), ...visit(info.rawValue)];
    }
    if (info.key === "run") {
      return yamlRunValueMatches(info.rawValue, matcher, visit);
    }
    if (info.key === "command" || info.key === "entrypoint") {
      return [...commandNodeMatches(info, matcher), ...visit(info.rawValue)];
    }
    return visit(info.rawValue);
  });
  return pipe(
    Arr.fromIterable(parseAllDocuments(source, { merge: true })),
    Arr.flatMap((document) => visit(document.contents)),
  );
};

type TomlValueNode = ReturnType<typeof tomlEntries>[number]["pair"]["value"];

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
  return pipe(node.elements, Arr.map(tomlStringValue), Arr.getSomes);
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
  const items = tomlArrayStrings(value);
  const launched = pipe(
    items,
    Arr.flatMap((item) => shellLaunchMatches(item, index, matcher)),
  );
  if (Arr.isReadonlyArrayNonEmpty(launched)) {
    return launched;
  }
  return argvMatchesAt(items, index, matcher);
};

const tomlCommandMatches = (
  value: TomlValueNode,
  index: number,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const direct = tomlStringValue(value);
  if (Option.isSome(direct)) {
    return commandValueMatches(direct.value, index, matcher);
  }
  return argvMatchesAt(tomlArrayStrings(value), index, matcher);
};

const tomlEntryMatches =
  (toolFile: boolean, matcher: BannedMatcher) =>
  ({ path, pair }: ReturnType<typeof tomlEntries>[number]): readonly CommandMatch[] => {
    const index = pair.range[START];
    if (toolFile && Option.contains(Arr.head(path), "tools") && path.length >= NEXT + NEXT) {
      return pipe(
        Arr.get(path, NEXT),
        Option.filter(matcher.isBannedToolName),
        Option.map((command): CommandMatch => ({ index, command })),
        Option.toArray,
      );
    }
    const last = Arr.last(path);
    if (Option.contains(last, "command") || Option.contains(last, "entrypoint")) {
      return tomlCommandMatches(pair.value, index, matcher);
    }
    if (Option.contains(last, "run")) {
      return tomlRunMatches(pair.value, index, matcher);
    }
    return [];
  };

const tomlMatches = (
  entry: { readonly name: string; readonly file: string },
  source: string,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const entryMatcher = tomlEntryMatches(isToolVersions(entry), matcher);
  return pipe(
    readTomlProgram(source),
    Option.map(tomlEntries),
    Option.getOrElse((): readonly ReturnType<typeof tomlEntries>[number][] => []),
    Arr.flatMap(entryMatcher),
  );
};

const toolVersionsMatches = (source: string, matcher: BannedMatcher): readonly CommandMatch[] => {
  const found: CommandMatch[] = [];
  let offset = START;
  for (const line of Str.split("\n")(source)) {
    const trimmed = Str.trim(line);
    if (Str.isNonEmpty(trimmed) && !Str.startsWith(HASH)(trimmed)) {
      const tool = pipe(
        launchesIn(trimmed),
        Arr.head,
        Option.flatMap(({ words }) => Arr.head(words)),
        Option.filter(matcher.isBannedToolName),
      );
      if (Option.isSome(tool)) {
        found.push({ index: offset, command: tool.value });
      }
    }
    offset += line.length + NEXT;
  }
  return found;
};

const syncMatchesIn = (
  entry: { readonly name: string; readonly file: string },
  source: string,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const extension = extname(entry.name);
  if (Arr.contains(YAML_EXTENSIONS, extension)) {
    return yamlMatches(source, matcher);
  }
  if (extension === ".toml") {
    return tomlMatches(entry, source, matcher);
  }
  if (isToolVersions(entry)) {
    return toolVersionsMatches(source, matcher);
  }
  if (isContainerfile(entry.name)) {
    return containerfileMatches(source, matcher);
  }
  return shellLaunchMatches(source, START, matcher);
};

export const bannedCommandsIn = (
  entry: { readonly name: string; readonly file: string },
  source: string,
  matcher: BannedMatcher,
): Effect.Effect<readonly CommandMatch[]> => {
  if (isJsFile(entry.name)) {
    return jsMatchesIn({ name: entry.name, isConfig: isConfigSource(entry.name) }, source, matcher);
  }
  if (isJsonExtension(extname(entry.name))) {
    return jsonMatchesIn(entry.name, source, matcher);
  }
  if (isNativeFile(entry.name)) {
    return nativeMatchesIn(entry.name, source, matcher);
  }
  return Effect.succeed(syncMatchesIn(entry, source, matcher));
};
