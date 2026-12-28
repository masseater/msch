import { YAML_EXTENSIONS } from "@r_masseater/msch-vocabulary";
import {
  isContainerfileName,
  isJsonExtension,
  isToolVersions,
} from "@r_masseater/msch-workspace/scanned-files";
import { Array as Arr, Effect, Option, pipe } from "effect";
import { extname } from "pathe";
import { isAlias, isMap, isPair, isSeq, parseAllDocuments } from "yaml";
import type { Document } from "yaml";

import { isConfigSource } from "#/check-placement/index.ts";

import { containerfileMatches } from "./banned-containerfile.ts";
import {
  argvMatchesAt,
  commandValueMatches,
  isNativeFile,
  nativeMatchesIn,
  scalarText,
  shellLaunchMatches,
  toolVersionsMatches,
} from "./banned-native.ts";
import type { BannedMatcher, CommandMatch } from "./banned-native.ts";
import { isJsFile, jsMatchesIn, jsonMatchesIn } from "./banned-scripts.ts";
import { tomlMatches } from "./banned-toml.ts";

export type { BannedMatcher } from "./banned-native.ts";

/** @hime5 msch.banned-sources.start */
const START = 0;

/** @hime5 msch.banned-sources.resolve-alias */
type ResolveAlias = (raw: unknown) => unknown;

/** @hime5 msch.banned-sources.yaml-context */
interface YamlContext {
  readonly resolve: ResolveAlias;
  readonly matcher: BannedMatcher;
  readonly siblingArgs: readonly string[];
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
    if (Arr.isReadonlyArrayNonEmpty(context.siblingArgs)) {
      return argvMatchesAt([value.value, ...context.siblingArgs], valueAt, context.matcher);
    }
    return commandValueMatches(value.value, valueAt, context.matcher);
  }
  return pipe(
    seqStrings(context.resolve, rawValue, ancestors),
    Option.match({
      onNone: (): readonly CommandMatch[] => [],
      onSome: (words) => argvMatchesAt([...words, ...context.siblingArgs], keyAt, context.matcher),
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

const mapSiblingArgs = (
  resolve: ResolveAlias,
  items: readonly unknown[],
  ancestors: ReadonlySet<object>,
): readonly string[] =>
  pipe(
    items,
    Arr.findFirst((item) => {
      const resolved = resolve(item);
      return isPair(resolved) && pairInfoOf(resolve, resolved).key === "args";
    }),
    Option.flatMap((item) => {
      const resolved = resolve(item);
      if (!isPair(resolved)) {
        return Option.none();
      }
      return seqStrings(resolve, resolved.value, ancestors);
    }),
    Option.getOrElse((): readonly string[] => []),
  );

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

const yamlRunSeqMatches = (
  value: { readonly items: readonly unknown[] },
  target: { readonly keyAt: number; readonly ancestors: ReadonlySet<object> },
  context: YamlContext,
): readonly CommandMatch[] => {
  if (target.ancestors.has(value)) {
    return [];
  }
  const allScalar = pipe(
    value.items,
    Arr.every((item) => Option.isSome(scalarText(context.resolve(item)))),
  );
  if (allScalar) {
    const found = pipe(
      seqStrings(context.resolve, value, target.ancestors),
      Option.match({
        onNone: (): readonly CommandMatch[] => [],
        onSome: (words) => argvMatchesAt(words, target.keyAt, context.matcher),
      }),
    );
    if (Arr.isReadonlyArrayNonEmpty(found)) {
      return found;
    }
  }
  const next = nextAncestors(target.ancestors, value);
  return pipe(
    value.items,
    Arr.flatMap((item) =>
      Option.match(scalarText(context.resolve(item)), {
        onNone: () => context.visit(item, next),
        onSome: ({ text, index }) => shellLaunchMatches(text, index, context.matcher),
      }),
    ),
  );
};

const yamlRunValueMatches = (
  target: {
    readonly rawValue: unknown;
    readonly keyAt: number;
    readonly ancestors: ReadonlySet<object>;
  },
  context: YamlContext,
): readonly CommandMatch[] => {
  const value = context.resolve(target.rawValue);
  const scalar = scalarText(value);
  if (Option.isSome(scalar)) {
    return shellLaunchMatches(scalar.value.text, scalar.value.index, context.matcher);
  }
  if (isSeq(value)) {
    return yamlRunSeqMatches(value, { keyAt: target.keyAt, ancestors: target.ancestors }, context);
  }
  return context.visit(value, target.ancestors);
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
    return yamlRunValueMatches({ rawValue: info.rawValue, keyAt: info.keyAt, ancestors }, context);
  }
  if (info.key === "command" || info.key === "entrypoint") {
    return [
      ...commandNodeMatches(info, context, ancestors),
      ...context.visit(info.rawValue, ancestors),
    ];
  }
  return context.visit(info.rawValue, ancestors);
};

/** @hime5 msch.banned-sources.yaml-visit-state */
interface YamlVisitState {
  readonly resolve: ResolveAlias;
  readonly matcher: BannedMatcher;
  readonly ancestors: ReadonlySet<object>;
  readonly siblingArgs: readonly string[];
  readonly recurse: (raw: unknown, next: YamlVisitState) => readonly CommandMatch[];
}

const visitYamlItems = (
  items: readonly unknown[],
  state: YamlVisitState,
): readonly CommandMatch[] =>
  pipe(
    items,
    Arr.flatMap((item) => state.recurse(item, state)),
  );

const visitYamlNodePair = (
  node: { readonly key: unknown; readonly value: unknown },
  next: ReadonlySet<object>,
  state: YamlVisitState,
): readonly CommandMatch[] => {
  const context: YamlContext = {
    resolve: state.resolve,
    matcher: state.matcher,
    siblingArgs: state.siblingArgs,
    visit: (child, childAncestors) =>
      state.recurse(child, { ...state, ancestors: childAncestors, siblingArgs: [] }),
  };
  return visitYamlPair(pairInfoOf(state.resolve, node), context, next);
};

const visitYamlContainer = (
  node: object,
  next: ReadonlySet<object>,
  state: YamlVisitState,
): readonly CommandMatch[] => {
  if (isMap(node)) {
    const args = mapSiblingArgs(state.resolve, node.items, next);
    return visitYamlItems(node.items, { ...state, ancestors: next, siblingArgs: args });
  }
  if (isSeq(node)) {
    return visitYamlItems(node.items, { ...state, ancestors: next, siblingArgs: [] });
  }
  return [];
};

const visitYamlWithArgs = (raw: unknown, state: YamlVisitState): readonly CommandMatch[] => {
  const node = state.resolve(raw);
  if (!isObjectNode(node) || state.ancestors.has(node)) {
    return [];
  }
  const next = nextAncestors(state.ancestors, node);
  if (isPair(node)) {
    return visitYamlNodePair(node, next, state);
  }
  return visitYamlContainer(node, next, state);
};

const yamlMatchesInDoc = (
  document: Document.Parsed,
  matcher: BannedMatcher,
): readonly CommandMatch[] =>
  visitYamlWithArgs(document.contents, {
    resolve: (raw) => resolvedNode(document, raw, new Set()),
    matcher,
    ancestors: new Set(),
    siblingArgs: [],
    recurse: visitYamlWithArgs,
  });

const yamlMatches = (source: string, matcher: BannedMatcher): readonly CommandMatch[] =>
  pipe(
    Arr.fromIterable(parseAllDocuments(source, { merge: true })),
    Arr.flatMap((document) => yamlMatchesInDoc(document, matcher)),
  );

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
  if (isContainerfileName(entry.name)) {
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
