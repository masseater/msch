import { YAML_EXTENSIONS } from "@r_masseater/msch-vocabulary";
import { isJsonExtension, isToolVersions } from "@r_masseater/msch-workspace/scanned-files";
import { launchesIn } from "@r_masseater/msch-workspace/shell-launches";
import { readTomlProgram, tomlEntries } from "@r_masseater/msch-workspace/toml-entries";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { extname } from "pathe";
import { isAlias, isMap, isPair, isSeq, parseAllDocuments } from "yaml";
import type { Document } from "yaml";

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

/** @hime5 msch.banned-sources.resolve-alias */
type ResolveAlias = (raw: unknown) => unknown;

/** @hime5 msch.banned-sources.yaml-context */
interface YamlContext {
  readonly resolve: ResolveAlias;
  readonly matcher: BannedMatcher;
  readonly visit: (raw: unknown, ancestors: ReadonlySet<object>) => readonly CommandMatch[];
}

const isObjectNode = (node: unknown): node is object => node !== null && typeof node === "object";

const nextAncestors = (ancestors: ReadonlySet<object>, node: object): ReadonlySet<object> =>
  new Set([...ancestors, node]);

const seqStrings = (
  resolve: ResolveAlias,
  rawNode: unknown,
  ancestors: ReadonlySet<object>,
): Option.Option<readonly string[]> => {
  const node = resolve(rawNode);
  if (!isSeq(node) || ancestors.has(node)) {
    return Option.none();
  }
  const hasString = pipe(
    node.items,
    Arr.some((item) => Option.isSome(scalarText(resolve(item)))),
  );
  if (!hasString) {
    return Option.none();
  }
  return Option.some(
    pipe(
      node.items,
      Arr.map((item) =>
        pipe(
          scalarText(resolve(item)),
          Option.match({ onNone: () => "_", onSome: ({ text }) => text }),
        ),
      ),
    ),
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
  context: YamlContext,
  ancestors: ReadonlySet<object>,
): readonly CommandMatch[] => {
  if (Option.isSome(value)) {
    return commandValueMatches(value.value, valueAt, context.matcher);
  }
  return pipe(
    seqStrings(context.resolve, rawValue, ancestors),
    Option.match({
      onNone: (): readonly CommandMatch[] => [],
      onSome: (words) => argvMatchesAt(words, keyAt, context.matcher),
    }),
  );
};

const pairInfoOf = (
  resolve: ResolveAlias,
  node: { readonly key: unknown; readonly value: unknown },
): PairInfo => {
  const keyText = Option.orElse(scalarText(node.key), () => scalarText(resolve(node.key)));
  const resolvedValue = resolve(node.value);
  const valText = scalarText(resolvedValue);
  const keyAt = Option.match(keyText, { onNone: () => START, onSome: ({ index }) => index });
  const valueAt = Option.match(valText, { onNone: () => keyAt, onSome: ({ index }) => index });
  return {
    key: Option.match(keyText, { onNone: () => "", onSome: ({ text }) => text }),
    value: valText.pipe(Option.map(({ text }) => text)),
    keyAt,
    valueAt,
    rawValue: resolvedValue,
  };
};

const usesOwnMatches = (info: PairInfo, matcher: BannedMatcher): readonly CommandMatch[] => {
  if (Option.isSome(info.value) && matcher.isBannedAction(info.value.value)) {
    return [{ index: info.keyAt, command: info.value.value }];
  }
  return [];
};

const resolvedNode = (
  document: Document.Parsed,
  node: unknown,
  seen: ReadonlySet<unknown>,
): unknown => {
  if (isAlias(node) && !seen.has(node)) {
    const next = Option.fromUndefinedOr(node.resolve(document));
    if (Option.isSome(next)) {
      return resolvedNode(document, next.value, new Set([...seen, node]));
    }
  }
  return node;
};

const yamlRunValueMatches = (
  rawValue: unknown,
  context: YamlContext,
  ancestors: ReadonlySet<object>,
): readonly CommandMatch[] => {
  const value = context.resolve(rawValue);
  const scalar = scalarText(value);
  if (Option.isSome(scalar)) {
    return shellLaunchMatches(scalar.value.text, scalar.value.index, context.matcher);
  }
  if (isSeq(value)) {
    if (ancestors.has(value)) {
      return [];
    }
    const next = nextAncestors(ancestors, value);
    return pipe(
      value.items,
      Arr.flatMap((item) => yamlRunValueMatches(item, context, next)),
    );
  }
  return context.visit(value, ancestors);
};

const visitYamlPair = (
  info: PairInfo,
  context: YamlContext,
  ancestors: ReadonlySet<object>,
): readonly CommandMatch[] => {
  if (info.key === "uses") {
    return [...usesOwnMatches(info, context.matcher), ...context.visit(info.rawValue, ancestors)];
  }
  if (info.key === "run") {
    return yamlRunValueMatches(info.rawValue, context, ancestors);
  }
  if (info.key === "command" || info.key === "entrypoint") {
    return [
      ...commandNodeMatches(info, context, ancestors),
      ...context.visit(info.rawValue, ancestors),
    ];
  }
  return context.visit(info.rawValue, ancestors);
};

const yamlMatchesInDoc = (
  document: Document.Parsed,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const resolve: ResolveAlias = (raw) => resolvedNode(document, raw, new Set());
  const context: YamlContext = {
    resolve,
    matcher,
    visit: (raw, ancestors) => {
      const node = resolve(raw);
      if (!isObjectNode(node) || ancestors.has(node)) {
        return [];
      }
      const next = nextAncestors(ancestors, node);
      if (isPair(node)) {
        return visitYamlPair(pairInfoOf(resolve, node), context, next);
      }
      if (isMap(node) || isSeq(node)) {
        return pipe(
          node.items,
          Arr.flatMap((item) => context.visit(item, next)),
        );
      }
      return [];
    },
  };
  return context.visit(document.contents, new Set());
};

const yamlMatches = (source: string, matcher: BannedMatcher): readonly CommandMatch[] =>
  pipe(
    Arr.fromIterable(parseAllDocuments(source, { merge: true })),
    Arr.flatMap((document) => yamlMatchesInDoc(document, matcher)),
  );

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
