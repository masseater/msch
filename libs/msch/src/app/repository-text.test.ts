import { describe, expect, it } from "vite-plus/test";

import { zennMarkdown } from "#/features/define-lint-preset/index.ts";

import { secretsOf, textlintOf } from "./repository-text.ts";

const ARTICLES = "apps/zenn/articles/**/*.md";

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

  it("accepts ！ and ？ inside 「」 and inside the 『』 that marks a title", () => {
    expect(textlintOf({ articles: [] }).rules).toMatchObject({
      "preset-ja-technical-writing": {
        "no-exclamation-question-mark": { allow: [String.raw`/「[^」]*」|『[^』]*』/`] },
      },
    });
  });

  it("accepts a proper noun that repeats a character, such as a name written 「□□□」", () => {
    expect(textlintOf({ articles: [], properNouns: ["□□□"] }).rules).toMatchObject({
      "preset-ja-technical-writing": { "ja-no-successive-word": { allow: ["…", "□□□"] } },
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
});

const EXEMPT_PATHS = String.raw`(?:^|/)(?:fixtures|upstream|hooks/vendor)/`;

describe("secret scan", () => {
  it("skips only checker fixtures, upstream code and the upstream code vendored into mods", () => {
    expect(secretsOf().filter).toStrictEqual(
      expect.stringContaining(`matchesAny(attributes["path"], [\`${EXEMPT_PATHS}\`])`),
    );
  });
});
