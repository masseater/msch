import { launchesIn } from "@r_masseater/dravonel";
import { YAML_EXTENSIONS } from "@r_masseater/msch-vocabulary";
import { isJsonExtension, isToolVersions } from "@r_masseater/msch-workspace/scanned-files";
import { readTomlProgram, tomlEntries } from "@r_masseater/msch-workspace/toml-entries";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { extname } from "pathe";
import { isMap, isPair, isScalar, isSeq, parseAllDocuments, parseDocument } from "yaml";

import { isConfigSource } from "#/check-placement/index.ts";

import {
  argvMatchesAt,
  containerfileMatches,
  isContainerfile,
  isNativeFile,
  launchMatchesAt,
  nativeMatchesIn,
  shellLaunchMatches,
} from "./banned-native.ts";
import type { BannedMatcher, CommandMatch } from "./banned-native.ts";
import { isJsFile, jsMatchesIn } from "./banned-scripts.ts";

export type { BannedMatcher } from "./banned-native.ts";

/** @hime5 msch.banned-sources.start */
const START = 0;

/** @hime5 msch.banned-sources.next */
const NEXT = 1;

/** @hime5 msch.banned-sources.comment */
const HASH = "#";

const rangeStart = (node: unknown): number => {
  if (isScalar(node)) {
    return Option.getOrElse(
      pipe(Option.fromNullishOr(node.range), Option.flatMap(Arr.head)),
      () => START,
    );
  }
  return START;
};

const valueStartOrKey = (valueNode: unknown, keyAt: number): number => {
  if (isScalar(valueNode)) {
    return Option.getOrElse(
      pipe(Option.fromNullishOr(valueNode.range), Option.flatMap(Arr.head)),
      () => keyAt,
    );
  }
  return keyAt;
};

const scalarString = (node: unknown): Option.Option<string> => {
  if (isScalar(node) && Str.isString(node.value)) {
    return Option.some(node.value);
  }
  return Option.none();
};

const seqStrings = (node: unknown): Option.Option<readonly string[]> => {
  if (!isSeq(node)) {
    return Option.none();
  }
  return pipe(
    node.items,
    Arr.map(scalarString),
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
  readonly rawValue: unknown;
}

const commandNodeMatches = (
  { value, keyAt, rawValue }: PairInfo,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  if (Option.isSome(value)) {
    return commandValueMatches(value.value, valueStartOrKey(rawValue, keyAt), matcher);
  }
  return pipe(
    seqStrings(rawValue),
    Option.match({
      onNone: (): readonly CommandMatch[] => [],
      onSome: (words) => argvMatchesAt(words, keyAt, matcher),
    }),
  );
};

const walkPairs =
  (onPair: (info: PairInfo, inScripts: boolean) => readonly CommandMatch[]) =>
  (node: unknown, inScripts: boolean): readonly CommandMatch[] => {
    if (isPair(node)) {
      return onPair(
        {
          key: Option.getOrElse(scalarString(node.key), () => ""),
          value: scalarString(node.value),
          keyAt: rangeStart(node.key),
          rawValue: node.value,
        },
        inScripts,
      );
    }
    if (isMap(node) || isSeq(node)) {
      return pipe(
        node.items,
        Arr.flatMap((item) => walkPairs(onPair)(item, inScripts)),
      );
    }
    return [];
  };

const yamlMatches = (source: string, matcher: BannedMatcher): readonly CommandMatch[] => {
  const visit: (node: unknown, inScripts: boolean) => readonly CommandMatch[] = walkPairs(
    (info) => {
      if (
        info.key === "uses" &&
        Option.isSome(info.value) &&
        matcher.isBannedAction(info.value.value)
      ) {
        return [{ index: info.keyAt, command: info.value.value }];
      }
      if (info.key === "run" && Option.isSome(info.value)) {
        return shellLaunchMatches(
          info.value.value,
          valueStartOrKey(info.rawValue, info.keyAt),
          matcher,
        );
      }
      if (info.key === "command" || info.key === "entrypoint") {
        return commandNodeMatches(info, matcher);
      }
      return visit(info.rawValue, false);
    },
  );
  return pipe(
    Arr.fromIterable(parseAllDocuments(source)),
    Arr.flatMap((document) => visit(document.contents, false)),
  );
};

const jsonMatches = (source: string, matcher: BannedMatcher): readonly CommandMatch[] => {
  const visit: (node: unknown, inScripts: boolean) => readonly CommandMatch[] = walkPairs(
    (info, inScripts) => {
      if (inScripts && Option.isSome(info.value)) {
        return launchMatchesAt(info.value.value, info.keyAt, matcher);
      }
      if (info.key === "command") {
        return commandNodeMatches(info, matcher);
      }
      return visit(info.rawValue, info.key === "scripts");
    },
  );
  return visit(parseDocument(source).contents, false);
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

const tomlMatches = (
  entry: { readonly name: string; readonly file: string },
  source: string,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const toolFile = isToolVersions(entry);
  return pipe(
    readTomlProgram(source),
    Option.map(tomlEntries),
    Option.getOrElse((): readonly ReturnType<typeof tomlEntries>[number][] => []),
    Arr.flatMap(({ path, pair }): readonly CommandMatch[] => {
      const index = pair.range[START];
      if (toolFile && Option.contains(Arr.head(path), "tools") && path.length >= NEXT + NEXT) {
        return pipe(
          Arr.get(path, NEXT),
          Option.filter(matcher.isBannedToolName),
          Option.map((command): CommandMatch => ({ index, command })),
          Option.toArray,
        );
      }
      if (Option.contains(Arr.last(path), "command")) {
        const direct = tomlStringValue(pair.value);
        if (Option.isSome(direct)) {
          return commandValueMatches(direct.value, index, matcher);
        }
        return argvMatchesAt(tomlArrayStrings(pair.value), index, matcher);
      }
      return [];
    }),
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

const configFileMatches = (
  entry: { readonly name: string; readonly file: string },
  source: string,
  matcher: BannedMatcher,
): Option.Option<readonly CommandMatch[]> => {
  const extension = extname(entry.name);
  if (Arr.contains(YAML_EXTENSIONS, extension)) {
    return Option.some(yamlMatches(source, matcher));
  }
  if (isJsonExtension(extension)) {
    return Option.some(jsonMatches(source, matcher));
  }
  if (extension === ".toml") {
    return Option.some(tomlMatches(entry, source, matcher));
  }
  return Option.none();
};

const syncMatchesIn = (
  entry: { readonly name: string; readonly file: string },
  source: string,
  matcher: BannedMatcher,
): readonly CommandMatch[] =>
  Option.getOrElse(configFileMatches(entry, source, matcher), () => {
    if (isToolVersions(entry)) {
      return toolVersionsMatches(source, matcher);
    }
    if (isContainerfile(entry.name)) {
      return containerfileMatches(source, matcher);
    }
    return shellLaunchMatches(source, START, matcher);
  });

export const bannedCommandsIn = (
  entry: { readonly name: string; readonly file: string },
  source: string,
  matcher: BannedMatcher,
): Effect.Effect<readonly CommandMatch[]> => {
  if (isJsFile(entry.name)) {
    return jsMatchesIn({ name: entry.name, isConfig: isConfigSource(entry.name) }, source, matcher);
  }
  if (isNativeFile(entry.name)) {
    return nativeMatchesIn(entry.name, source, matcher);
  }
  return Effect.succeed(syncMatchesIn(entry, source, matcher));
};
