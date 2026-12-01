import { Option } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { markdownOf } from "#/features/define-lint-preset/index.ts";

import { textlintOf } from "./repository-text.ts";

const ARTICLE = "apps/zenn/articles/out.md";

const markdownIgnores = (published: readonly string[]): unknown =>
  markdownOf({ indexSkill: Option.none(), published }).ignores;

describe("published Zenn articles", () => {
  it("leaves a published article out of the text checks", () => {
    expect(textlintOf({ published: [ARTICLE] }).ignores).toContain(ARTICLE);
    expect(textlintOf({ published: [] }).ignores).not.toContain(ARTICLE);
  });

  it("leaves a published article out of the Markdown checks", () => {
    expect(markdownIgnores([ARTICLE])).toContain(ARTICLE);
    expect(markdownIgnores([])).not.toContain(ARTICLE);
  });
});
