import { japaneseLetterCount } from "@r_masseater/quinvaro";
import presetJa from "@r_masseater/textlint-rule-preset-ja";
import {
  Array as Arr,
  Data,
  Option,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { UserConfig } from "vite-plus";

import { requireWithLinderaKuromojin } from "./kuromojin.ts";

type Preset = NonNullable<NonNullable<UserConfig["textlint"]>["presets"]>[string];

type Rule = Preset["rules"][string];

type Reporter = Extract<Rule, (...args: never) => unknown>;

type Fixable = Exclude<Rule, Reporter>;

/** @hime5 msch.textlint-presets.no-handlers */
const NO_HANDLERS = {};

/** @hime5 msch.textlint-presets.context-argument */
const CONTEXT = 0;

/** @hime5 msch.textlint-presets.latin-words */
const LATIN_WORDS = /\p{Script=Latin}+/gv;

/** @hime5 msch.textlint-presets.no-letters */
const NO_LETTERS = 0;

const countOf = (text: string, pattern: RegExp): number =>
  Arr.length(Str.match(text, pattern).pipe(Option.getOrElse(() => [])));

const writtenInJapanese = (text: string): boolean => {
  const letters = japaneseLetterCount(text);
  return letters > NO_LETTERS && letters >= countOf(text, LATIN_WORDS);
};

const isPreset = Schema.is(
  Schema.declare(
    (value): value is Preset =>
      Predicate.hasProperty(value, "rules") &&
      Predicate.isObject(value.rules) &&
      Predicate.hasProperty(value, "rulesConfig") &&
      Predicate.isObject(value.rulesConfig),
  ),
);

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

class JapanesePreset extends Data.Class<Preset> {}

const japanesePreset = (specifier: string, loaded: unknown): Preset => {
  const { rules, rulesConfig } = presetOf(specifier, loaded);
  return new JapanesePreset({ rules: pipe(rules, Rec.map(forJapanese)), rulesConfig });
};

/** @hime5 msch.textlint-presets.presets */
export const textlintPresets: NonNullable<NonNullable<UserConfig["textlint"]>["presets"]> = {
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
