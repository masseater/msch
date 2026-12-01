import { layer } from "@effect/vitest";
import { Array as Arr, Effect } from "effect";
import { expect } from "vite-plus/test";

import { gitRepositoryWith, fixtureLayer } from "#/shared/lib/repository.test.support.ts";

import { publishedArticlesIn } from "./published-articles.ts";

const article = (published: boolean): string =>
  Arr.join(
    [
      "---",
      'title: "記事"',
      'emoji: "🔤"',
      'type: "tech"',
      'topics: ["font"]',
      `published: ${String(published)}`,
      "---",
      "",
      "本文。",
      "",
    ],
    "\n",
  );

const listsPublished = Effect.gen(function* listsPublished() {
  const root = yield* gitRepositoryWith({
    "apps/zenn/articles/out.md": article(true),
    "apps/zenn/articles/draft.md": article(false),
    "docs/articles/note.md": "---\npublished: true\n---\n\n本文。\n",
  });
  const found = yield* publishedArticlesIn(root);
  expect(found).toStrictEqual(["apps/zenn/articles/out.md"]);
});

layer(fixtureLayer)("publishedArticlesIn", (it) => {
  it.effect(
    "lists the Zenn articles marked published and leaves drafts and other notes",
    () => listsPublished,
  );
});
