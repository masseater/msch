import { DEPENDENCY_SECTION } from "@r_masseater/glossary";
import { collectNodes, isRecord } from "@r_masseater/msch-workspace/config-comments";
import type { loadLanguage } from "@r_masseater/msch-workspace/tree-sitter";
import { readTree } from "@r_masseater/msch-workspace/tree-sitter";
import { matcher } from "@r_masseater/quinvaro/glob";
import { Array as Arr, Effect, Option, Predicate, String as Str, pipe } from "effect";
import { parse as parseScript } from "rolldown/utils";
import type { ESTree } from "rolldown/utils";
import { isMap, isPair, isScalar, isSeq, parseDocument } from "yaml";
import type { Document } from "yaml";

type Language = Effect.Success<ReturnType<typeof loadLanguage>>;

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

/** @hime5 msch.applied-uses.shell-words */
const SHELL_WORDS = ["word"];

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

const shellWordsIn =
  (bash: Language) =>
  ({ index, text }: LocatedText): readonly LocatedText[] =>
    pipe(
      readTree({
        language: bash,
        source: text,
        read: (root) =>
          pipe(
            root.descendantsOfType(SHELL_WORDS),
            Arr.filter(Predicate.isNotNullish),
            Arr.map((node) => ({ index: index + node.startIndex, text: node.text })),
          ),
      }),
      Option.getOrElse((): readonly LocatedText[] => []),
    );

const commandUses =
  (bash: Language, applied: readonly AppliedPackage[]) =>
  (command: LocatedText): readonly Use[] =>
    pipe(shellWordsIn(bash)(command), Arr.flatMap(usesBy(applied, runsBin)));

type StringLiteral = Pick<ESTree.StringLiteral, "type" | "value" | "start">;

const isStringLiteral = (value: unknown): value is StringLiteral =>
  isRecord(value) &&
  value["type"] === "Literal" &&
  Predicate.isString(value["value"]) &&
  Predicate.isNumber(value["start"]);

const scriptLiterals = (name: string, source: string): Effect.Effect<readonly LocatedText[]> =>
  Effect.tryPromise({
    try: () => parseScript(name, source),
    catch: () => [],
  }).pipe(
    Effect.map(({ program }) =>
      pipe(
        collectNodes(isStringLiteral)(program),
        Arr.map(({ start, value }) => ({ index: start, text: value })),
      ),
    ),
    Effect.orElseSucceed((): readonly LocatedText[] => []),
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
  (applied: readonly AppliedPackage[], bash: Language) =>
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
      Arr.flatMap(commandUses(bash, applied)),
    );
    return [...declared, ...scripts];
  };

/** @internal */
export const usesInFile =
  (applied: readonly AppliedPackage[], bash: Language) =>
  (name: string, source: string): Effect.Effect<readonly Use[]> => {
    const commands = commandUses(bash, applied);
    if (isScriptFile(name)) {
      return scriptLiterals(name, source).pipe(
        Effect.map(
          Arr.flatMap((literal) => [
            ...usesBy(applied, namesPackage)(literal),
            ...commands({ index: literal.index + QUOTE_WIDTH, text: literal.text }),
          ]),
        ),
      );
    }
    if (isShellFile(name)) {
      return Effect.succeed(commands({ index: START, text: source }));
    }
    if (isYamlFile(name)) {
      return Effect.succeed(
        pipe(parseDocument(source).contents, valuesUnder(RUN_KEY), Arr.flatMap(commands)),
      );
    }
    return Effect.succeed([]);
  };
