import { DEPENDENCY_SECTION } from "@r_masseater/glossary";
import { collectNodes, isRecord } from "@r_masseater/msch-workspace/config-comments";
import { matcher } from "@r_masseater/quinvaro/glob";
import { Array as Arr, Effect, Option, Predicate, String as Str, pipe } from "effect";
import { parse as parseScript } from "rolldown/utils";
import type { ESTree } from "rolldown/utils";
import { isMap, isPair, isScalar, isSeq, parseAllDocuments, parseDocument } from "yaml";
import type { Document } from "yaml";

import { shellWordsIn } from "#/literal-strings/index.ts";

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

/** @hime5 msch.applied-uses.script-files */
const SCRIPT_FILES = ["**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"];

/** @hime5 msch.applied-uses.shell-files */
const SHELL_FILES = ["**/*.{sh,bash,zsh}", "**/.vite-hooks/*", "**/.husky/*", "**/.githooks/*"];

/** @hime5 msch.applied-uses.yaml-files */
const YAML_FILES = ["**/*.{yml,yaml}"];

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

/** @hime5 msch.applied-uses.single-element */
const SINGLE_ELEMENT = 1;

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

type StringLiteral = Pick<ESTree.StringLiteral, "type" | "value" | "start">;

const isStringLiteral = (value: unknown): value is StringLiteral =>
  isRecord(value) &&
  value["type"] === "Literal" &&
  Predicate.isString(value["value"]) &&
  Predicate.isNumber(value["start"]);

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
  isRecord(value) &&
  value["type"] === "TemplateLiteral" &&
  Arr.isArray(value["expressions"]) &&
  Arr.isArray(value["quasis"]) &&
  Predicate.isNumber(value["start"]);

const isStaticTemplate = (value: TemplateLiteralNode): boolean =>
  value.expressions.length === START && value.quasis.length === SINGLE_ELEMENT;

const quasiTextsOf = (node: TemplateLiteralNode): readonly LocatedText[] =>
  pipe(
    node.quasis,
    Arr.flatMap((quasi) =>
      pipe(
        Option.fromNullishOr(quasi.value.cooked),
        Option.filter(Str.isNonEmpty),
        Option.map((text): LocatedText => ({ index: quasi.start, text })),
        Option.toArray,
      ),
    ),
  );

const staticTemplateTexts = (node: TemplateLiteralNode): readonly LocatedText[] => {
  if (!isStaticTemplate(node)) {
    return [];
  }
  return pipe(
    Arr.head(node.quasis),
    Option.flatMap((quasi) => Option.fromNullishOr(quasi.value.cooked)),
    Option.map((text): LocatedText => ({ index: node.start + QUOTE_WIDTH, text })),
    Option.toArray,
  );
};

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
        const literals = pipe(
          collectNodes(isStringLiteral)(program),
          Arr.map(({ start, value }): LocatedText => ({ index: start + QUOTE_WIDTH, text: value })),
        );
        const templates = collectNodes(isTemplateLiteral)(program);
        const staticTemplates = pipe(templates, Arr.flatMap(staticTemplateTexts));
        const allQuasis = pipe(templates, Arr.flatMap(quasiTextsOf));
        return {
          exact: [...literals, ...staticTemplates],
          commands: [...literals, ...allQuasis],
        };
      },
    }),
  );

const scalarText = (node: unknown): Option.Option<LocatedText> =>
  pipe(
    Option.liftPredicate(node, isScalar),
    Option.flatMap(({ value, range }) =>
      Option.all({
        text: Option.liftPredicate(value, Predicate.isString),
        index: pipe(Option.fromNullishOr(range), Option.flatMap(Arr.head)),
      }),
    ),
  );

const pairsOf = (node: unknown): readonly unknown[] => {
  if (isMap(node) || isSeq(node)) {
    return node.items;
  }
  return [];
};

const valuesUnder =
  (key: string) =>
  (node: unknown): readonly LocatedText[] =>
    pipe(
      pairsOf(node),
      Arr.flatMap((item) => {
        if (!isPair(item)) {
          return valuesUnder(key)(item);
        }
        const own = pipe(
          scalarText(item.key),
          Option.filter(({ text }) => text === key),
          Option.flatMap(() => scalarText(item.value)),
          Option.toArray,
        );
        return [...own, ...valuesUnder(key)(item.value)];
      }),
    );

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
      const documents = Arr.fromIterable(parseAllDocuments(source));
      return Effect.succeed(
        pipe(
          documents,
          Arr.flatMap((document) => valuesUnder(RUN_KEY)(document.contents)),
          Arr.flatMap(commands),
        ),
      );
    }
    return Effect.succeed([]);
  };
