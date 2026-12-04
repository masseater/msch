import { TextlintKernelDescriptor } from "@textlint/kernel";
import type { TextlintKernelRule } from "@textlint/kernel";
import type { TextlintRuleModule } from "@textlint/types";
import { Array as Arr, Effect, Option, Record as Rec, pipe } from "effect";
import { createLinter } from "textlint";
import { loadBuiltinPlugins } from "textlint/lib/src/loader/TextlintrcLoader.js";
import { describe, expect, it } from "vite-plus/test";

import {
  textlintFilters,
  textlintPresets,
  zennMarkdown,
} from "#/features/define-lint-preset/index.ts";

import { secretsOf, textlintOf } from "./repository-text.ts";

const ARTICLES = "apps/zenn/articles/**/*.md";

const PRESET = "preset-ja-technical-writing";
const RULES = ["no-exclamation-question-mark", "ja-no-successive-word"];
const ALLOWLIST = "allowlist";

const ruleIn =
  (rules: Readonly<Record<string, TextlintRuleModule>>) =>
  (ruleId: string): readonly TextlintKernelRule[] =>
    pipe(
      Rec.get(rules, ruleId),
      Option.map((rule) => ({ ruleId, rule, options: true })),
      Option.toArray,
    );

const check = <Value>(found: Effect.Effect<Value>, assert: (value: Value) => void): Promise<void> =>
  Effect.runPromise(found.pipe(Effect.map(assert)));

const messagesIn = (
  text: string,
  properNouns: readonly string[] = [],
): Effect.Effect<readonly string[]> =>
  Effect.gen(function* lintedMessages() {
    const { rules } = yield* Rec.get(textlintPresets, PRESET).pipe(Effect.fromOption, Effect.orDie);
    const filter = yield* Rec.get(textlintFilters, ALLOWLIST).pipe(Effect.fromOption, Effect.orDie);
    const options = yield* pipe(
      Option.fromNullishOr(textlintOf({ articles: [], properNouns }).filters),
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

const articleSources = (articles: readonly string[]): unknown => textlintOf({ articles }).sources;

describe("article stores", () => {
  it("checks the articles of a store on their own, in the です・ます style that articles use", () => {
    expect(articleSources([ARTICLES])).toMatchObject([
      {
        files: [ARTICLES],
        rules: {
          "preset-ja-technical-writing": {
            "no-mix-dearu-desumasu": { preferInBody: "ですます", preferInList: "ですます" },
          },
        },
      },
    ]);
    expect(textlintOf({ articles: [ARTICLES] }).ignores).toContain(ARTICLES);
  });

  it("reads Zenn articles with the Zenn Markdown plugin, so container fences are not prose", () => {
    expect(articleSources([ARTICLES])).toMatchObject([{ plugins: { "zenn-markdown": true } }]);
    expect(textlintOf({ articles: [ARTICLES] })).toHaveProperty(
      ["pluginModules", "zenn-markdown"],
      zennMarkdown,
    );
  });

  it("adds no source and no ignore when the repository declares no store", () => {
    expect(articleSources([])).toStrictEqual([]);
    expect(textlintOf({ articles: [] }).ignores).not.toContain(ARTICLES);
  });
});

describe("prose rules", () => {
  it("accepts the two-character ellipsis 「……」 that Japanese typesetting uses", () => {
    expect(textlintOf({ articles: [] }).rules).toMatchObject({
      "preset-ja-technical-writing": { "ja-no-successive-word": { allow: ["…"] } },
    });
  });
});

describe("quotations", () => {
  it("leaves the text of a block quote alone, because it is someone else's words", () => {
    const config = textlintOf({ articles: [], sources: [{ files: ["**/*.ts"], plugins: {} }] });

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

const EXEMPT_PATHS = String.raw`(?:^|/)(?:fixtures|upstream|hooks/vendor)/`;

describe("secret scan", () => {
  it("skips only checker fixtures, upstream code and the upstream code vendored into mods", () => {
    expect(secretsOf().filter).toStrictEqual(
      expect.stringContaining(`matchesAny(attributes["path"], [\`${EXEMPT_PATHS}\`])`),
    );
  });
});
