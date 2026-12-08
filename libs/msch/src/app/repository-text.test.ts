import { TextlintKernelDescriptor } from "@textlint/kernel";
import type { TextlintKernelRule } from "@textlint/kernel";
import type { TextlintRuleModule } from "@textlint/types";
import { Array as Arr, Effect, Option, Record as Rec, pipe } from "effect";
import { createLinter } from "textlint";
import { loadBuiltinPlugins } from "textlint/lib/src/loader/TextlintrcLoader.js";
import { describe, expect, it } from "vite-plus/test";

import { textlintFilters, textlintPresets } from "#/features/define-lint-preset/index.ts";

import { secretsOf, textlintOf } from "./repository-text.ts";

/**
 * Glob of Zenn article files the textlint sources are checked against.
 * @hime5 msch.test.repository-text.articles
 */
const ARTICLES = "apps/zenn/articles/**/*.md";

/**
 * Japanese technical-writing textlint preset the tests lint with.
 * @hime5 msch.test.repository-text.preset
 */
const PRESET = "preset-ja-technical-writing";

/**
 * Preset rules the tests turn on, enough to show what the allowlist lets through.
 * @hime5 msch.test.repository-text.rules
 */
const RULES = ["no-exclamation-question-mark", "ja-no-successive-word"];

/**
 * Textlint filter that lets proper nouns and quoted speech through.
 * @hime5 msch.test.repository-text.allowlist
 */
const ALLOWLIST = "allowlist";

/** Looks up a preset rule by id as a kernel rule entry, or none when absent. */
const ruleIn =
  (rules: Readonly<Record<string, TextlintRuleModule>>) =>
  (ruleId: string): readonly TextlintKernelRule[] =>
    pipe(
      Rec.get(rules, ruleId),
      Option.map((rule) => ({ ruleId, rule, options: true })),
      Option.toArray,
    );

/** Runs an effect and applies assertions to its value. */
const check = <Value>(found: Effect.Effect<Value>, assert: (value: Value) => void): Promise<void> =>
  Effect.runPromise(found.pipe(Effect.map(assert)));

/** Lints Markdown with the preset rules and the repository's allowlist and lists the messages. */
const messagesIn = (
  text: string,
  properNouns: readonly string[] = [],
): Effect.Effect<readonly string[]> =>
  Effect.gen(function* lintedMessages() {
    const { rules } = yield* Rec.get(textlintPresets, PRESET).pipe(Effect.fromOption, Effect.orDie);
    const filter = yield* Rec.get(textlintFilters, ALLOWLIST).pipe(Effect.fromOption, Effect.orDie);
    const options = yield* pipe(
      Option.fromNullishOr(textlintOf({ properNouns }).filters),
      Option.flatMap((filters) => Rec.get(filters, ALLOWLIST)),
      Effect.fromOption,
      Effect.orDie,
    );
    const builtIn = yield* Effect.promise(loadBuiltinPlugins);
    const kernelRules = pipe(RULES, Arr.flatMap(ruleIn(rules)));
    const linter = createLinter({
      descriptor: new TextlintKernelDescriptor({
        rules: [...kernelRules],
        filterRules: [{ ruleId: ALLOWLIST, rule: filter, options }],
        plugins: builtIn.toKernelOptions().plugins ?? [],
      }),
    });
    const result = yield* Effect.promise(() => linter.lintText(text, "doc.md"));
    return pipe(
      result.messages,
      Arr.map((message) => message.message),
    );
  });

describe("text sources", () => {
  it("checks a source apart from the other Markdown, in the style it names", () => {
    const config = textlintOf({
      sources: [{ files: [ARTICLES], plugins: { articles: true }, style: "ですます" }],
    });

    expect(config.sources).toMatchObject([
      {
        files: [ARTICLES],
        plugins: { articles: true },
        rules: {
          "preset-ja-technical-writing": {
            "no-mix-dearu-desumasu": { preferInBody: "ですます", preferInList: "ですます" },
          },
        },
      },
    ]);
    expect(config.ignores).toContain(ARTICLES);
  });

  it("checks a source in the である style unless it names another", () => {
    expect(textlintOf({ sources: [{ files: ["**/*.ts"], plugins: {} }] }).sources).toMatchObject([
      {
        rules: {
          "preset-ja-technical-writing": {
            "no-mix-dearu-desumasu": { preferInBody: "である", preferInList: "である" },
          },
        },
      },
    ]);
  });
});

describe("prose rules", () => {
  it("accepts the two-character ellipsis 「……」 that Japanese typesetting uses", () => {
    expect(textlintOf({}).rules).toMatchObject({
      "preset-ja-technical-writing": { "ja-no-successive-word": { allow: ["…"] } },
    });
  });
});

describe("quotations", () => {
  it("leaves the text of a block quote alone, because it is someone else's words", () => {
    const config = textlintOf({ sources: [{ files: ["**/*.ts"], plugins: {} }] });

    expect(config.filters).toMatchObject({ "node-types": { nodeTypes: ["BlockQuote"] } });
    expect(config.sources).toMatchObject([
      { filters: { "node-types": { nodeTypes: ["BlockQuote"] } } },
    ]);
    expect(config.filterModules).toHaveProperty("node-types");
  });

  it("leaves the text inside 「」 and 『』 alone, one level of nesting included", () =>
    check(
      messagesIn("説明は「好きです！「意味」だけ？」と書く。『創造！』も同じ。これは何？\n"),
      (messages) => {
        expect(messages).toStrictEqual([expect.stringContaining("？")]);
      },
    ));

  it("leaves the words of a speaker in a ::: container alone, such as a person quoted in an article", () =>
    check(messagesIn(":::speaker\nこれは何？\n:::\n\n本文は何？\n"), (messages) => {
      expect(messages).toStrictEqual([expect.stringContaining("？")]);
    }));

  it("lets a proper noun of the repository through, such as a name written 「□□□」", () =>
    check(messagesIn("担当は □□□ の人だ。\n", ["□□□"]), (messages) => {
      expect(messages).toStrictEqual([]);
    }));
});

/**
 * Path pattern the secret scan must skip: checker fixtures, upstream code and code vendored into
 * mods.
 * @hime5 msch.test.repository-text.exempt-paths
 */
const EXEMPT_PATHS = String.raw`(?:^|/)(?:fixtures|upstream|hooks/vendor)/`;

describe("secret scan", () => {
  it("skips only checker fixtures, upstream code and the upstream code vendored into mods", () => {
    expect(secretsOf().filter).toStrictEqual(
      expect.stringContaining(`matchesAny(attributes["path"], [\`${EXEMPT_PATHS}\`])`),
    );
  });
});
