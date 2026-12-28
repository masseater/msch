import { YAML_EXTENSIONS } from "@r_masseater/msch-vocabulary";
import { isToolVersions } from "@r_masseater/msch-workspace/scanned-files";
import { readTomlProgram, tomlEntries } from "@r_masseater/msch-workspace/toml-entries";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { extname } from "pathe";
import { isMap, isPair, isScalar, isSeq, parseAllDocuments, parseDocument } from "yaml";

import { isConfigSource } from "#/check-placement/index.ts";

import {
  containerfileMatches,
  isContainerfile,
  isNativeFile,
  nativeMatchesIn,
  shellLaunchMatches,
} from "./banned-native.ts";
import type { BannedMatcher, CommandMatch } from "./banned-native.ts";
import { isJsFile, jsMatchesIn, launchMatchesAt } from "./banned-scripts.ts";

export type { BannedMatcher } from "./banned-native.ts";

/** @hime5 msch.banned-sources.json-extensions */
const JSON_EXTENSIONS: ReadonlySet<string> = new Set([".json", ".jsonc"]);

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

const scalarString = (node: unknown): Option.Option<string> => {
  if (isScalar(node) && Str.isString(node.value)) {
    return Option.some(node.value);
  }
  return Option.none();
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
    ({ key, value, keyAt, rawValue }) => {
      if (key === "uses" && Option.isSome(value) && matcher.isBannedAction(value.value)) {
        return [{ index: keyAt, command: value.value }];
      }
      if (key === "run" && Option.isSome(value)) {
        return shellLaunchMatches(value.value, keyAt, matcher);
      }
      return visit(rawValue, false);
    },
  );
  return pipe(
    Arr.fromIterable(parseAllDocuments(source)),
    Arr.flatMap((document) => visit(document.contents, false)),
  );
};

const jsonMatches = (source: string, matcher: BannedMatcher): readonly CommandMatch[] => {
  const visit: (node: unknown, inScripts: boolean) => readonly CommandMatch[] = walkPairs(
    ({ key, value, keyAt, rawValue }, inScripts) => {
      if (inScripts && Option.isSome(value)) {
        return launchMatchesAt(value.value, keyAt, matcher);
      }
      if (key === "command" && Option.isSome(value)) {
        return commandValueMatches(value.value, keyAt, matcher);
      }
      return visit(rawValue, key === "scripts");
    },
  );
  return visit(parseDocument(source).contents, false);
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
      if (toolFile && Option.contains(Arr.head(path), "tools") && path.length === NEXT + NEXT) {
        return pipe(
          Arr.get(path, NEXT),
          Option.filter(matcher.isBannedToolName),
          Option.map((command): CommandMatch => ({ index, command })),
          Option.toArray,
        );
      }
      if (
        Option.contains(Arr.last(path), "command") &&
        pair.value.type === "TOMLValue" &&
        Str.isString(pair.value.value)
      ) {
        return commandValueMatches(pair.value.value, index, matcher);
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
      const tool = Arr.headNonEmpty(Str.split(" ")(trimmed));
      if (matcher.isBannedToolName(tool)) {
        found.push({ index: offset, command: tool });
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
  if (JSON_EXTENSIONS.has(extension)) {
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
