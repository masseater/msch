import type { scriptMentions } from "@r_masseater/agent-md-rules/skill-scripts";
import { yamlKind } from "@r_masseater/fu4";
import type { defineRule } from "@r_masseater/fu4";
import { keysOf, pairsOf, valueAt } from "@r_masseater/fu4-rules/rules";
import { YAML_EXTENSIONS } from "@r_masseater/msch-vocabulary";
import { Array as Arr, Option, String as Str, pipe } from "effect";

export const yamlExtensionOf = (file: string): Option.Option<string> =>
  Arr.findFirst(YAML_EXTENSIONS, (extension) => Str.endsWith(extension)(file));

type RuleContext = Parameters<Parameters<typeof defineRule>[0]["check"]>[0];

export type YamlNode = NonNullable<
  Parameters<Parameters<typeof defineRule>[0]["check"]>[0]["source"]["yaml"]
>;

type ScriptMention = ReturnType<typeof scriptMentions>[number];

export interface Located extends Pick<ScriptMention, "text" | "line" | "column"> {}

export const beforeRefOf = (uses: string): string => Arr.headNonEmpty(Str.split(uses, "@"));

export const triggersOf = (node: YamlNode): readonly string[] => {
  if (node.kind === yamlKind().scalar) {
    return [node.value];
  }
  if (node.kind === yamlKind().sequence) {
    return pipe(
      node.children,
      Arr.map(({ value }) => value),
    );
  }
  return keysOf(node);
};

export const rootOf = ({ source }: RuleContext): Option.Option<YamlNode> =>
  Option.fromNullishOr(source.yaml);

export const stringOf = (node: Option.Option<YamlNode>): Option.Option<Located> =>
  pipe(
    node,
    Option.filter(({ kind }) => kind === yamlKind().scalar),
    Option.map(({ value, line, column }) => ({ text: value, line, column })),
  );

export const childOf =
  (key: string) =>
  (node: Option.Option<YamlNode>): Option.Option<YamlNode> =>
    pipe(node, Option.flatMap(valueAt(key)));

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

export const itemsOf = (node: Option.Option<YamlNode>): readonly YamlNode[] =>
  pipe(
    node,
    Option.filter(({ kind }) => kind === yamlKind().sequence),
    Option.map(({ children }) => children),
    Option.getOrElse((): readonly YamlNode[] => []),
  );

export const entriesOf = (
  node: Option.Option<YamlNode>,
): readonly (readonly [string, YamlNode])[] =>
  pipe(
    node,
    Option.map(pairsOf),
    Option.getOrElse(() => []),
    Arr.map((pair) => [pair.key.value, pair.value] as const),
  );

export const scalarsIn = (node: YamlNode): readonly Located[] => {
  if (node.kind === yamlKind().scalar) {
    return [{ text: node.value, line: node.line, column: node.column }];
  }
  return pipe(
    node.children,
    Arr.flatMap((child) => scalarsIn(child)),
  );
};

const ownValuesNamed = (name: string, node: YamlNode): readonly YamlNode[] => {
  if (node.kind !== yamlKind().mapping) {
    return [];
  }
  return pipe(
    pairsOf(node),
    Arr.filter((pair) => pair.key.value === name),
    Arr.map((pair) => pair.value),
  );
};

export const valuesNamed =
  (name: string) =>
  (node: YamlNode): readonly YamlNode[] => [
    ...ownValuesNamed(name, node),
    ...pipe(node.children, Arr.flatMap(valuesNamed(name))),
  ];

export const descend =
  (...keys: readonly string[]) =>
  (node: Option.Option<YamlNode>): Option.Option<YamlNode> => {
    let found = node;
    for (const key of keys) {
      found = pipe(found, childOf(key));
    }
    return found;
  };
