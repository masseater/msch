import { DEPENDENCY_SECTION, SCRIPT_EXTENSIONS } from "@r_masseater/glossary";
import { SHELL_INTERPRETERS, YAML_EXTENSIONS } from "@r_masseater/msch-vocabulary";
import { collectNodes } from "@r_masseater/msch-workspace/config-comments";
import { stringsIn } from "@r_masseater/msch-workspace/workspace";
import { matcher } from "@r_masseater/quinvaro/glob";
import { Array as Arr, Effect, Option, Predicate, String as Str, pipe } from "effect";
import { parse as parseScript } from "rolldown/utils";
import { isMap, isPair, isSeq, parseAllDocuments, parseDocument } from "yaml";
import type { Document } from "yaml";

import { scalarText, shellWordsIn } from "#/literal-strings/index.ts";
import { expandedMapPairs, yamlResolver } from "#/yaml-tree/index.ts";
import type { YamlResolver } from "#/yaml-tree/index.ts";

/** @hime5 msch.applied-uses.applied-package */
export interface AppliedPackage {
  readonly name: string;
  readonly bins: readonly string[];
}

/** @hime5 msch.applied-uses.rule-hosts */
const RULE_HOSTS: readonly string[] = [
  "@r_masseater/fu4",
  "@r_masseater/h56m",
  "@r_masseater/hime5",
  "@r_masseater/wism",
  "@r_masseater/y8",
];

/** @hime5 msch.applied-uses.use */
export interface Use {
  readonly index: number;
  readonly name: string;
}

/** @hime5 msch.applied-uses.located-text */
interface LocatedText {
  readonly index: number;
  readonly text: string;
}

/** @hime5 msch.applied-uses.dot-width */
const DOT_WIDTH = 1;

/** @hime5 msch.applied-uses.script-files */
const SCRIPT_FILES = [
  `**/*.{${pipe(SCRIPT_EXTENSIONS, Arr.map(Str.slice(DOT_WIDTH)), Arr.join(","))}}`,
];

/** @hime5 msch.applied-uses.shell-files */
const SHELL_FILES = [
  `**/*.{${Arr.join(SHELL_INTERPRETERS, ",")}}`,
  "**/.vite-hooks/*",
  "**/.husky/*",
  "**/.githooks/*",
];

/** @hime5 msch.applied-uses.yaml-files */
const YAML_FILES = [
  `**/*.{${pipe(
    YAML_EXTENSIONS,
    Arr.map((ext) => Str.slice(".".length)(ext)),
    Arr.join(","),
  )}}`,
];

export const DEPENDENCY_FIELDS = [
  DEPENDENCY_SECTION.dependencies,
  DEPENDENCY_SECTION.devDependencies,
  DEPENDENCY_SECTION.peerDependencies,
] as const;

/** @hime5 msch.applied-uses.scripts-field */
const SCRIPTS_FIELD = "scripts";

/** @hime5 msch.applied-uses.run-key */
const RUN_KEY = "run";

/** @hime5 msch.applied-uses.subpath-separator */
const SUBPATH_SEPARATOR = "/";

/** @hime5 msch.applied-uses.quote-width */
const QUOTE_WIDTH = 1;

/** @hime5 msch.applied-uses.start */
const START = 0;

const isScriptFile = matcher(SCRIPT_FILES);

const isShellFile = matcher(SHELL_FILES);

const isYamlFile = matcher(YAML_FILES);

const namesPackage =
  (text: string) =>
  ({ name }: AppliedPackage): boolean =>
    !Arr.contains(RULE_HOSTS, name) &&
    (text === name || Str.startsWith(`${name}${SUBPATH_SEPARATOR}`)(text));

const isNamed =
  (text: string) =>
  ({ name }: AppliedPackage): boolean =>
    name === text && !Arr.contains(RULE_HOSTS, name);

const runsBin =
  (word: string) =>
  ({ bins }: AppliedPackage): boolean =>
    pipe(bins, Arr.contains(word));

const usesBy =
  (
    applied: readonly AppliedPackage[],
    uses: (text: string) => (entry: AppliedPackage) => boolean,
  ) =>
  ({ index, text }: LocatedText): readonly Use[] =>
    pipe(
      applied,
      Arr.filter(uses(text)),
      Arr.map(({ name }) => ({ index, name })),
    );

const commandUses =
  (applied: readonly AppliedPackage[]) =>
  ({ index, text }: LocatedText): readonly Use[] =>
    pipe(shellWordsIn(text, index), Arr.flatMap(usesBy(applied, runsBin)));

/** @hime5 msch.applied-uses.template-quasi */
interface TemplateQuasi {
  readonly start: number;
  readonly value: { readonly cooked: string | null };
}

/** @hime5 msch.applied-uses.template-literal */
interface TemplateLiteralNode {
  readonly start: number;
  readonly expressions: readonly unknown[];
  readonly quasis: readonly TemplateQuasi[];
}

const isTemplateLiteral = (value: unknown): value is TemplateLiteralNode =>
  Predicate.isReadonlyObject(value) &&
  !Arr.isArray(value) &&
  value["type"] === "TemplateLiteral" &&
  Arr.isArray(value["expressions"]) &&
  Arr.isArray(value["quasis"]) &&
  Predicate.isNumber(value["start"]);

const interpolatedQuasiStarts = (program: unknown): ReadonlySet<number> =>
  new Set(
    pipe(
      collectNodes(isTemplateLiteral)(program),
      Arr.filter((node) => node.expressions.length > START),
      Arr.flatMap((node) => node.quasis),
      Arr.map((quasi) => quasi.start),
    ),
  );

/** @hime5 msch.applied-uses.script-extract */
interface ScriptExtract {
  readonly exact: readonly LocatedText[];
  readonly commands: readonly LocatedText[];
}

const scriptExtracts = (name: string, source: string): Effect.Effect<ScriptExtract> =>
  Effect.tryPromise({
    try: () => parseScript(name, source),
    catch: (): ScriptExtract => ({ exact: [], commands: [] }),
  }).pipe(
    Effect.match({
      onFailure: (empty) => empty,
      onSuccess: ({ program }): ScriptExtract => {
        const interpolated = interpolatedQuasiStarts(program);
        const all = stringsIn(program);
        const commands = pipe(
          all,
          Arr.map(({ text, start }): LocatedText => ({ index: start + QUOTE_WIDTH, text })),
        );
        const exact = pipe(
          all,
          Arr.filter(({ start }) => !interpolated.has(start)),
          Arr.map(({ text, start }): LocatedText => ({ index: start + QUOTE_WIDTH, text })),
        );
        return { exact, commands };
      },
    }),
  );

const pairsOf = (node: unknown): readonly unknown[] => {
  if (isMap(node) || isSeq(node)) {
    return node.items;
  }
  return [];
};

const scalarTextsOf = (resolve: YamlResolver, node: unknown): readonly LocatedText[] => {
  const resolved = resolve(node);
  if (isSeq(resolved)) {
    return pipe(
      resolved.items,
      Arr.map((item) => scalarText(resolve(item))),
      Arr.getSomes,
    );
  }
  return Option.toArray(scalarText(resolved));
};

const valuesUnder =
  (key: string, resolve: YamlResolver, ancestors: ReadonlySet<object>) =>
  (rawNode: unknown): readonly LocatedText[] => {
    const node = resolve(rawNode);
    if (node === null || typeof node !== "object" || ancestors.has(node)) {
      return [];
    }
    const next = new Set([...ancestors, node]);
    let items = pairsOf(node);
    if (isMap(node)) {
      items = expandedMapPairs(resolve, node, ancestors);
    }
    return pipe(
      items,
      Arr.flatMap((rawItem) => {
        const item = resolve(rawItem);
        if (!isPair(item)) {
          return valuesUnder(key, resolve, next)(item);
        }
        const own = pipe(
          Option.orElse(scalarText(item.key), () => scalarText(resolve(item.key))),
          Option.filter(({ text }) => text === key),
          Option.match({
            onNone: (): readonly LocatedText[] => [],
            onSome: () => scalarTextsOf(resolve, item.value),
          }),
        );
        return [...own, ...valuesUnder(key, resolve, next)(item.value)];
      }),
    );
  };

const fieldOf = (document: Document, field: string): unknown => document.get(field, true);

const mapEntries = (node: unknown): readonly (readonly [LocatedText, unknown])[] =>
  pipe(
    pairsOf(node),
    Arr.filter(isPair),
    Arr.flatMap((pair) =>
      pipe(
        scalarText(pair.key),
        Option.map((key) => [key, pair.value] as const),
        Option.toArray,
      ),
    ),
  );

/** @internal */
export const manifestUses =
  (applied: readonly AppliedPackage[]) =>
  (source: string): readonly Use[] => {
    const document = parseDocument(source);
    const declared = pipe(
      DEPENDENCY_FIELDS,
      Arr.flatMap((field) => mapEntries(fieldOf(document, field))),
      Arr.map(([key]) => key),
      Arr.flatMap(usesBy(applied, isNamed)),
    );
    const scripts = pipe(
      mapEntries(fieldOf(document, SCRIPTS_FIELD)),
      Arr.flatMap(([, value]) => Option.toArray(scalarText(value))),
      Arr.map(({ index, text }) => ({ index: index + QUOTE_WIDTH, text })),
      Arr.flatMap(commandUses(applied)),
    );
    return [...declared, ...scripts];
  };

/** @internal */
export const usesInFile =
  (applied: readonly AppliedPackage[]) =>
  (name: string, source: string): Effect.Effect<readonly Use[]> => {
    const commands = commandUses(applied);
    if (isScriptFile(name)) {
      return scriptExtracts(name, source).pipe(
        Effect.map(({ exact, commands: commandLiterals }) => [
          ...pipe(exact, Arr.flatMap(usesBy(applied, namesPackage))),
          ...pipe(commandLiterals, Arr.flatMap(commands)),
        ]),
      );
    }
    if (isShellFile(name)) {
      return Effect.succeed(commands({ index: START, text: source }));
    }
    if (isYamlFile(name)) {
      const documents = Arr.fromIterable(parseAllDocuments(source, { merge: true }));
      return Effect.succeed(
        pipe(
          documents,
          Arr.flatMap((document) =>
            valuesUnder(RUN_KEY, yamlResolver(document), new Set())(document.contents),
          ),
          Arr.flatMap(commands),
        ),
      );
    }
    return Effect.succeed([]);
  };
