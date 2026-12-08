import presetJa from "@r_masseater/textlint-rule-preset-ja";
import type { ToolSections } from "@r_masseater/vite-plus-adopt";
import { Array as Arr, Option, Predicate, Record as Rec, String as Str, pipe } from "effect";

import { requireWithLinderaKuromojin } from "./kuromojin.config.ts";

/** A textlint preset as the textlint section of Vite+ accepts it. */
type Preset = NonNullable<NonNullable<ToolSections["textlint"]>["presets"]>[string];

/** One rule of a textlint preset, either a reporter or a linter and fixer pair. */
type Rule = Preset["rules"][string];

/** A textlint rule that only reports. */
type Reporter = Extract<Rule, (...args: never) => unknown>;

/** A textlint rule that can also fix what it reports. */
type Fixable = Exclude<Rule, Reporter>;

/**
 * Handlers a rule returns when it should not look at a document at all.
 * @hime5 msch.textlint-presets.no-handlers
 */
const NO_HANDLERS = {};

/**
 * Position of the rule context among a reporter's arguments.
 * @hime5 msch.textlint-presets.context-argument
 */
const CONTEXT = 0;

/**
 * Finds every Japanese letter in a text.
 * @hime5 msch.textlint-presets.japanese-letters
 */
const JAPANESE_LETTERS = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/gv;

/**
 * Finds every run of Latin letters in a text.
 * @hime5 msch.textlint-presets.latin-words
 */
const LATIN_WORDS = /\p{Script=Latin}+/gv;

/**
 * A text with no Japanese letters is not Japanese.
 * @hime5 msch.textlint-presets.none
 */
const NONE = 0;

/** Counts the matches of a pattern in a text. */
const countOf = (text: string, pattern: RegExp): number =>
  Arr.length(Str.match(text, pattern).pipe(Option.getOrElse(() => [])));

/** Tells whether a document is mostly Japanese, so Japanese writing rules apply to it. */
const writtenInJapanese = (text: string): boolean => {
  const letters = countOf(text, JAPANESE_LETTERS);
  return letters > NONE && letters >= countOf(text, LATIN_WORDS);
};

/** Tells whether a loaded module is a textlint preset. */
const isPreset = (value: unknown): value is Preset =>
  Predicate.hasProperty(value, "rules") &&
  Predicate.isObject(value.rules) &&
  Predicate.hasProperty(value, "rulesConfig") &&
  Predicate.isObject(value.rulesConfig);

/** Finds the textlint preset in a loaded module, looking through default exports. */
const presetIn = (value: unknown): Option.Option<Preset> => {
  if (isPreset(value)) {
    return Option.some(value);
  }
  if (Predicate.hasProperty(value, "default")) {
    return presetIn(value.default);
  }
  return Option.none();
};

/** Loads CommonJS presets with the Lindera tokenizer in place of kuromoji. */
const required = requireWithLinderaKuromojin(import.meta.url);

/** Takes the preset out of a loaded module, failing when the module holds none. */
const presetOf = (specifier: string, loaded: unknown): Preset =>
  Option.getOrThrowWith(
    presetIn(loaded),
    () => new TypeError(`${specifier} does not export a textlint preset`),
  );

/** What textlint hands a rule while it reads one document. */
type Context = Parameters<Reporter>[typeof CONTEXT];

/** Wraps a rule context so a rule sees the document as textlint gave it. */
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

/** Makes a rule look only at documents written in Japanese. */
const japaneseOnly =
  (reporter: Reporter): Reporter =>
  (context, options) => {
    if (writtenInJapanese(context.getSource())) {
      return reporter(reportingJapanese(context), options);
    }
    return NO_HANDLERS;
  };

/** Limits a reporter or a linter and fixer pair to Japanese documents. */
const forJapanese = (rule: Reporter | Readonly<Fixable>): Rule => {
  if (Predicate.isFunction(rule)) {
    return japaneseOnly(rule);
  }
  return { linter: japaneseOnly(rule.linter), fixer: japaneseOnly(rule.fixer) };
};

/** Loads a Japanese writing preset so that it leaves English documents alone. */
const japanesePreset = (specifier: string, loaded: unknown): Preset => {
  const { rules, rulesConfig } = presetOf(specifier, loaded);
  return { rules: pipe(rules, Rec.map(forJapanese)), rulesConfig };
};

/**
 * Writing presets the lint preset gives textlint, limited to Japanese documents.
 * @hime5 msch.textlint-presets.presets
 */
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
