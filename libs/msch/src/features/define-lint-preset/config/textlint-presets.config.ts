import presetJa from "@r_masseater/textlint-rule-preset-ja";
import type { ToolSections } from "@r_masseater/vite-plus-adopt";
import { Array as Arr, Option, Predicate, Record as Rec, String as Str, pipe } from "effect";

import { requireWithLinderaKuromojin } from "./kuromojin.config.ts";

type Preset = NonNullable<NonNullable<ToolSections["textlint"]>["presets"]>[string];

type Rule = Preset["rules"][string];

type Reporter = Extract<Rule, (...args: never) => unknown>;

type Fixable = Exclude<Rule, Reporter>;

/** @hime5 msch.textlint-presets.no-handlers Handlers a rule returns when it should not look at a document at all. */
const NO_HANDLERS = {};

/** @hime5 msch.textlint-presets.context-argument Position of the rule context among a reporter's arguments. */
const CONTEXT = 0;

/** @hime5 msch.textlint-presets.japanese-letters Finds every Japanese letter in a text. */
const JAPANESE_LETTERS = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/gv;

/** @hime5 msch.textlint-presets.latin-words Finds every run of Latin letters in a text. */
const LATIN_WORDS = /\p{Script=Latin}+/gv;

/** @hime5 msch.textlint-presets.none A text with no Japanese letters is not Japanese. */
const NONE = 0;

const countOf = (text: string, pattern: RegExp): number =>
  Arr.length(Str.match(text, pattern).pipe(Option.getOrElse(() => [])));

const writtenInJapanese = (text: string): boolean => {
  const letters = countOf(text, JAPANESE_LETTERS);
  return letters > NONE && letters >= countOf(text, LATIN_WORDS);
};

const isPreset = (value: unknown): value is Preset =>
  Predicate.hasProperty(value, "rules") &&
  Predicate.isObject(value.rules) &&
  Predicate.hasProperty(value, "rulesConfig") &&
  Predicate.isObject(value.rulesConfig);

const presetIn = (value: unknown): Option.Option<Preset> => {
  if (isPreset(value)) {
    return Option.some(value);
  }
  if (Predicate.hasProperty(value, "default")) {
    return presetIn(value.default);
  }
  return Option.none();
};

const required = requireWithLinderaKuromojin(import.meta.url);

const presetOf = (specifier: string, loaded: unknown): Preset =>
  Option.getOrThrowWith(
    presetIn(loaded),
    () => new TypeError(`${specifier} does not export a textlint preset`),
  );

type Context = Parameters<Reporter>[typeof CONTEXT];

const reportingJapanese = (context: Context): Context => ({
  get id(): Context["id"] {
    return context.id;
  },
  get Syntax(): Context["Syntax"] {
    return context.Syntax;
  },
  get severity(): Context["severity"] {
    return context.severity;
  },
  get RuleError(): Context["RuleError"] {
    return context.RuleError;
  },
  get fixer(): Context["fixer"] {
    return context.fixer;
  },
  get locator(): Context["locator"] {
    return context.locator;
  },
  getFilePath: () => context.getFilePath(),
  getSource: (node, beforeCount, afterCount) => context.getSource(node, beforeCount, afterCount),
  getConfigBaseDir: () => context.getConfigBaseDir(),
  report: (node, error): void => {
    if (writtenInJapanese(context.getSource(node))) {
      context.report(node, error);
    }
  },
});

const japaneseOnly =
  (reporter: Reporter): Reporter =>
  (context, options) => {
    if (writtenInJapanese(context.getSource())) {
      return reporter(reportingJapanese(context), options);
    }
    return NO_HANDLERS;
  };

const forJapanese = (rule: Reporter | Readonly<Fixable>): Rule => {
  if (Predicate.isFunction(rule)) {
    return japaneseOnly(rule);
  }
  return { linter: japaneseOnly(rule.linter), fixer: japaneseOnly(rule.fixer) };
};

const japanesePreset = (specifier: string, loaded: unknown): Preset => {
  const { rules, rulesConfig } = presetOf(specifier, loaded);
  return { rules: pipe(rules, Rec.map(forJapanese)), rulesConfig };
};

/** @hime5 msch.textlint-presets.presets Writing presets the lint preset gives textlint, limited to Japanese documents. */
export const textlintPresets: NonNullable<NonNullable<ToolSections["textlint"]>["presets"]> = {
  "@r_masseater/preset-ja": japanesePreset("@r_masseater/textlint-rule-preset-ja", presetJa),
  "@textlint-ja/preset-ai-writing": japanesePreset(
    "@textlint-ja/textlint-rule-preset-ai-writing",
    required("@textlint-ja/textlint-rule-preset-ai-writing"),
  ),
  "preset-ja-technical-writing": japanesePreset(
    "textlint-rule-preset-ja-technical-writing",
    required("textlint-rule-preset-ja-technical-writing"),
  ),
};
