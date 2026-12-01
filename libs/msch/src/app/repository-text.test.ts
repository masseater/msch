import { Option } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { markdownOf } from "#/features/define-lint-preset/index.ts";

import { textlintOf } from "./repository-text.ts";

const ARTICLE = "apps/zenn/articles/out.md";
const DRAFT = "apps/zenn/articles/draft.md";

const draftSources = (drafts: readonly string[]): unknown =>
  textlintOf({ published: [], drafts }).sources;

const markdownIgnores = (published: readonly string[]): unknown =>
  markdownOf({ indexSkill: Option.none(), published }).ignores;

describe("published Zenn articles", () => {
  it("leaves a published article out of the text checks", () => {
    expect(textlintOf({ published: [ARTICLE], drafts: [] }).ignores).toContain(ARTICLE);
    expect(textlintOf({ published: [], drafts: [] }).ignores).not.toContain(ARTICLE);
  });

  it("leaves a published article out of the Markdown checks", () => {
    expect(markdownIgnores([ARTICLE])).toContain(ARTICLE);
    expect(markdownIgnores([])).not.toContain(ARTICLE);
  });
});

describe("Zenn drafts", () => {
  it("checks a draft on its own, in the です・ます style that Zenn articles use", () => {
    expect(draftSources([DRAFT])).toMatchObject([
      {
        files: [DRAFT],
        rules: {
          "preset-ja-technical-writing": {
            "no-mix-dearu-desumasu": { preferInBody: "ですます", preferInList: "ですます" },
          },
        },
      },
    ]);
    expect(textlintOf({ published: [], drafts: [DRAFT] }).ignores).toContain(DRAFT);
  });

  it("adds no source when the repository has no draft", () => {
    expect(draftSources([])).toStrictEqual([]);
  });
});
