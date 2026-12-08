import type { RuleContext, YamlNode } from "@r_masseater/fu4";
import { pairsOf, valueAt } from "@r_masseater/fu4/rules";
import { Array as Arr, Option, pipe } from "effect";

/**
 * A piece of text from a workflow file with the line and column where it appears, so findings can
 * point at it.
 */
export interface Located {
  readonly text: string;
  readonly line: number;
  readonly column: number;
}

/** Reads the parsed YAML tree of the file a rule is checking, if the file is YAML. */
export const rootOf = ({ source }: RuleContext): Option.Option<YamlNode> =>
  Option.fromNullishOr(source.yaml);

/** Reads a scalar YAML node as text with its position, or nothing for other kinds of node. */
export const stringOf = (node: Option.Option<YamlNode>): Option.Option<Located> =>
  pipe(
    node,
    Option.filter(({ kind }) => kind === "scalar"),
    Option.map(({ value, line, column }) => ({ text: value, line, column })),
  );

/** Steps from a YAML mapping to the value under a key. */
export const childOf =
  (key: string) =>
  (node: Option.Option<YamlNode>): Option.Option<YamlNode> =>
    pipe(node, Option.flatMap(valueAt(key)));

/**
 * Finds the key node of a mapping entry, so a finding can point at the key rather than its value.
 */
export const keyNodeOf =
  (key: string) =>
  (node: Option.Option<YamlNode>): Option.Option<YamlNode> =>
    pipe(
      node,
      Option.flatMap((mapping) =>
        pipe(
          pairsOf(mapping),
          Arr.findFirst((pair) => pair.key.value === key),
          Option.map((pair) => pair.key),
        ),
      ),
    );

/** Lists the entries of a YAML sequence, or none when the node is missing or something else. */
export const itemsOf = (node: Option.Option<YamlNode>): readonly YamlNode[] =>
  pipe(
    node,
    Option.filter(({ kind }) => kind === "sequence"),
    Option.map(({ children }) => children),
    Option.getOrElse((): readonly YamlNode[] => []),
  );

/** Lists the key and value pairs of a YAML mapping, or none when the node is missing. */
export const entriesOf = (
  node: Option.Option<YamlNode>,
): readonly (readonly [string, YamlNode])[] =>
  pipe(
    node,
    Option.map(pairsOf),
    Option.getOrElse(() => []),
    Arr.map((pair) => [pair.key.value, pair.value] as const),
  );

/** Collects every scalar anywhere under a YAML node, with its position. */
export const scalarsIn = (node: YamlNode): readonly Located[] => {
  if (node.kind === "scalar") {
    return [{ text: node.value, line: node.line, column: node.column }];
  }
  return pipe(
    node.children,
    Arr.flatMap((child) => scalarsIn(child)),
  );
};

/** Lists the values a mapping holds directly under a given key. */
const ownValuesNamed = (name: string, node: YamlNode): readonly YamlNode[] => {
  if (node.kind !== "mapping") {
    return [];
  }
  return pipe(
    pairsOf(node),
    Arr.filter((pair) => pair.key.value === name),
    Arr.map((pair) => pair.value),
  );
};

/** Lists the values under a given key at any depth below a YAML node. */
export const valuesNamed =
  (name: string) =>
  (node: YamlNode): readonly YamlNode[] => [
    ...ownValuesNamed(name, node),
    ...pipe(node.children, Arr.flatMap(valuesNamed(name))),
  ];

/** Follows a path of keys down through nested YAML mappings. */
export const descend =
  (...keys: readonly string[]) =>
  (node: Option.Option<YamlNode>): Option.Option<YamlNode> => {
    let found = node;
    for (const key of keys) {
      found = pipe(found, childOf(key));
    }
    return found;
  };
