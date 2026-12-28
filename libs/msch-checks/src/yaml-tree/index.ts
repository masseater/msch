import { Array as Arr, Option, pipe } from "effect";
import { isAlias, isMap, isPair, isScalar, isSeq } from "yaml";
import type { Document, Pair } from "yaml";

/** @hime5 msch.yaml-tree.resolver */
export type YamlResolver = (raw: unknown) => unknown;

const resolveWithSeen = (
  document: Document.Parsed,
  node: unknown,
  seen: ReadonlySet<unknown>,
): unknown => {
  if (isAlias(node) && !seen.has(node)) {
    const next = Option.fromUndefinedOr(node.resolve(document));
    if (Option.isSome(next)) {
      return resolveWithSeen(document, next.value, new Set([...seen, node]));
    }
  }
  return node;
};

/** @internal */
export const yamlResolver =
  (document: Document.Parsed): YamlResolver =>
  (raw) =>
    resolveWithSeen(document, raw, new Set());

const isMergeTag = (tag: string | undefined): boolean =>
  Option.match(Option.fromUndefinedOr(tag), {
    onNone: () => true,
    onSome: (value) => value === "tag:yaml.org,2002:merge",
  });

/** @internal */
export const isMergePair = (pair: { readonly key: unknown }): boolean => {
  if (!isScalar(pair.key)) {
    return false;
  }
  if (!isMergeTag(pair.key.tag)) {
    return false;
  }
  if (typeof pair.key.value === "symbol") {
    return String(pair.key.value) === "Symbol(<<)";
  }
  return pair.key.type === "PLAIN" && pair.key.value === "<<";
};

const scalarStringValue = (node: unknown): Option.Option<string> => {
  if (isScalar(node) && typeof node.value === "string") {
    return Option.some(node.value);
  }
  return Option.none();
};

const stringKeyOf = (resolve: YamlResolver, key: unknown): Option.Option<string> =>
  Option.orElse(scalarStringValue(key), () => scalarStringValue(resolve(key)));

const mergeTargetsOf = (resolve: YamlResolver, rawValue: unknown): readonly unknown[] => {
  const value = resolve(rawValue);
  if (isMap(value)) {
    return [value];
  }
  if (isSeq(value)) {
    return pipe(value.items, Arr.map(resolve), Arr.filter(isMap));
  }
  return [];
};

const partitionMapItems = (
  resolve: YamlResolver,
  items: readonly unknown[],
): { readonly direct: readonly Pair[]; readonly merges: readonly unknown[] } => {
  const direct: Pair[] = [];
  const merges: unknown[] = [];
  for (const item of items) {
    const resolved = resolve(item);
    if (isPair(resolved)) {
      if (isMergePair(resolved)) {
        merges.push(...mergeTargetsOf(resolve, resolved.value));
      } else {
        direct.push(resolved);
      }
    }
  }
  return { direct, merges };
};

const keepFirstPairs = (
  resolve: YamlResolver,
  pairs: readonly Pair[],
  seenKeys: ReadonlySet<string>,
): { readonly kept: readonly Pair[]; readonly seenKeys: ReadonlySet<string> } => {
  const seen = new Set(seenKeys);
  const kept = pipe(
    pairs,
    Arr.filter((pair) => {
      const keyName = stringKeyOf(resolve, pair.key);
      if (Option.isNone(keyName)) {
        return true;
      }
      if (seen.has(keyName.value)) {
        return false;
      }
      seen.add(keyName.value);
      return true;
    }),
  );
  return { kept, seenKeys: seen };
};

const collectMapPairs = (
  resolve: YamlResolver,
  rawMap: unknown,
  seen: { readonly maps: ReadonlySet<object>; readonly keys: ReadonlySet<string> },
): readonly Pair[] => {
  const node = resolve(rawMap);
  if (!isMap(node) || seen.maps.has(node)) {
    return [];
  }
  const nextMaps = new Set([...seen.maps, node]);
  const { direct, merges } = partitionMapItems(resolve, node.items);
  const first = keepFirstPairs(resolve, direct, seen.keys);
  const merged = pipe(
    merges,
    Arr.flatMap((target) =>
      collectMapPairs(resolve, target, { maps: nextMaps, keys: first.seenKeys }),
    ),
  );
  return [...first.kept, ...keepFirstPairs(resolve, merged, first.seenKeys).kept];
};

/** @internal */
export const expandedMapPairs = (
  resolve: YamlResolver,
  rawMap: unknown,
  seenMaps: ReadonlySet<object> = new Set(),
): readonly Pair[] => collectMapPairs(resolve, rawMap, { maps: seenMaps, keys: new Set() });

const collectContainer = <Item>(
  resolve: YamlResolver,
  node: object,
  state: {
    readonly ancestors: ReadonlySet<object>;
    readonly recurse: (child: unknown) => readonly Item[];
  },
): readonly Item[] => {
  if (isMap(node)) {
    return pipe(expandedMapPairs(resolve, node, state.ancestors), Arr.flatMap(state.recurse));
  }
  if (isSeq(node)) {
    return pipe(node.items, Arr.flatMap(state.recurse));
  }
  return [];
};

/** @internal */
export const collectYaml = <Item>(
  resolve: YamlResolver,
  rawNode: unknown,
  onPair: (pair: Pair, recurse: (child: unknown) => readonly Item[]) => readonly Item[],
): readonly Item[] => {
  const walk =
    (ancestors: ReadonlySet<object>) =>
    (raw: unknown): readonly Item[] => {
      const node = resolve(raw);
      if (node === null || typeof node !== "object" || ancestors.has(node)) {
        return [];
      }
      const next = new Set([...ancestors, node]);
      const recurse = walk(next);
      if (isPair(node)) {
        return onPair(node, recurse);
      }
      return collectContainer(resolve, node, { ancestors, recurse });
    };
  return walk(new Set())(rawNode);
};
