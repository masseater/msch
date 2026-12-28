import { YAML_EXTENSIONS } from "@r_masseater/msch-vocabulary";
import { Array as Arr, Option, pipe } from "effect";
import { extname } from "pathe";
import { isMap, isPair, isSeq, parseAllDocuments } from "yaml";
import type { Document } from "yaml";

import { scalarText } from "#/literal-strings/index.ts";
import { expandedMapPairs, yamlResolver } from "#/yaml-tree/index.ts";
import type { YamlResolver } from "#/yaml-tree/index.ts";

import {
  argvMatchesAt,
  commandValueMatches,
  placeholderWordsOf,
  runArrayMatches,
  shellLaunchMatches,
} from "./banned-matchers.ts";
import type { BannedMatcher, CommandMatch, RunArrayItem } from "./banned-matchers.ts";

export const isYamlFile = (name: string): boolean => Arr.contains(YAML_EXTENSIONS, extname(name));

/** @hime5 msch.banned-yaml.start */
const START = 0;

/** @hime5 msch.banned-yaml.context */
interface YamlContext {
  readonly resolve: YamlResolver;
  readonly matcher: BannedMatcher;
  readonly siblingArgs: readonly string[];
  readonly visit: (raw: unknown, ancestors: ReadonlySet<object>) => readonly CommandMatch[];
}

const isObjectNode = (node: unknown): node is object => node !== null && typeof node === "object";

const nextAncestors = (ancestors: ReadonlySet<object>, node: object): ReadonlySet<object> =>
  new Set([...ancestors, node]);

const seqStrings = (
  resolve: YamlResolver,
  rawNode: unknown,
  ancestors: ReadonlySet<object>,
): Option.Option<readonly string[]> => {
  const node = resolve(rawNode);
  if (!isSeq(node) || ancestors.has(node)) {
    return Option.none();
  }
  return placeholderWordsOf(node.items, (item) =>
    pipe(
      scalarText(resolve(item)),
      Option.map(({ text }) => text),
    ),
  );
};

/** @hime5 msch.banned-yaml.pair-info */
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
  resolve: YamlResolver,
  node: { readonly key: unknown; readonly value: unknown },
): PairInfo => {
  const keyText = Option.orElse(scalarText(node.key), () => scalarText(resolve(node.key)));
  const resolvedValue = resolve(node.value);
  const valText = scalarText(resolvedValue);
  const keyAt = Option.match(keyText, { onNone: () => START, onSome: ({ index }) => index });
  const valueAt = Option.match(valText, { onNone: () => keyAt, onSome: ({ index }) => index });
  return {
    key: Option.match(keyText, { onNone: () => "", onSome: ({ text }) => text }),
    value: pipe(
      valText,
      Option.map(({ text }) => text),
    ),
    keyAt,
    valueAt,
    rawValue: resolvedValue,
  };
};

const mapSiblingArgs = (
  resolve: YamlResolver,
  mapNode: unknown,
  ancestors: ReadonlySet<object>,
): readonly string[] =>
  pipe(
    expandedMapPairs(resolve, mapNode),
    Arr.findFirst((pair) => pairInfoOf(resolve, pair).key === "args"),
    Option.flatMap((pair) => seqStrings(resolve, pair.value, ancestors)),
    Option.getOrElse((): readonly string[] => []),
  );

const usesOwnMatches = (info: PairInfo, matcher: BannedMatcher): readonly CommandMatch[] => {
  if (Option.isSome(info.value) && matcher.isBannedAction(info.value.value)) {
    return [{ index: info.keyAt, command: info.value.value }];
  }
  return [];
};

const yamlSeqStart = (
  seqNode: { readonly range?: readonly [number, number, number] | null },
  fallback: number,
): number =>
  Option.match(Option.fromNullishOr(seqNode.range), {
    onNone: () => fallback,
    onSome: ([start]) => start,
  });

const yamlNonScalarRunItem = (
  item: unknown,
  context: YamlContext,
  options: {
    readonly keyAt: number;
    readonly ancestors: ReadonlySet<object>;
    readonly collect: (
      seq: { readonly items: readonly unknown[] },
      keyAt: number,
    ) => readonly CommandMatch[];
  },
): RunArrayItem => {
  const resolved = context.resolve(item);
  if (isSeq(resolved)) {
    return {
      kind: "other",
      matches: options.collect(resolved, yamlSeqStart(resolved, options.keyAt)),
    };
  }
  return { kind: "other", matches: context.visit(item, options.ancestors) };
};

const yamlRunSeqMatches = (
  value: { readonly items: readonly unknown[] },
  target: { readonly keyAt: number; readonly ancestors: ReadonlySet<object> },
  context: YamlContext,
): readonly CommandMatch[] => {
  if (target.ancestors.has(value)) {
    return [];
  }
  const next = nextAncestors(target.ancestors, value);
  const options = {
    keyAt: target.keyAt,
    ancestors: next,
    collect: (
      seq: { readonly items: readonly unknown[] },
      keyAt: number,
    ): readonly CommandMatch[] => yamlRunSeqMatches(seq, { keyAt, ancestors: next }, context),
  };
  const entries = pipe(
    value.items,
    Arr.map((item): RunArrayItem =>
      Option.match(scalarText(context.resolve(item)), {
        onNone: (): RunArrayItem => yamlNonScalarRunItem(item, context, options),
        onSome: ({ text, index }): RunArrayItem => ({ kind: "scalar", text, index }),
      }),
    ),
  );
  return runArrayMatches(entries, target.keyAt, context.matcher);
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

/** @hime5 msch.banned-yaml.visit-state */
interface YamlVisitState {
  readonly resolve: YamlResolver;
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
    const args = mapSiblingArgs(state.resolve, node, next);
    const pairs = expandedMapPairs(state.resolve, node);
    return visitYamlItems(pairs, { ...state, ancestors: next, siblingArgs: args });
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

const dedupeMatches = (matches: readonly CommandMatch[]): readonly CommandMatch[] => {
  const seen = new Set<string>();
  return pipe(
    matches,
    Arr.filter((match) => {
      const key = `${String(match.index)}\0${match.command}`;
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    }),
  );
};

const yamlMatchesInDoc = (
  document: Document.Parsed,
  matcher: BannedMatcher,
): readonly CommandMatch[] =>
  dedupeMatches(
    visitYamlWithArgs(document.contents, {
      resolve: yamlResolver(document),
      matcher,
      ancestors: new Set(),
      siblingArgs: [],
      recurse: visitYamlWithArgs,
    }),
  );

export const yamlMatches = (source: string, matcher: BannedMatcher): readonly CommandMatch[] =>
  pipe(
    Arr.fromIterable(parseAllDocuments(source, { merge: true })),
    Arr.flatMap((document) => yamlMatchesInDoc(document, matcher)),
  );
