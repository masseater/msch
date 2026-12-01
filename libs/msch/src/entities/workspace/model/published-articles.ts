import { Array as Arr, Effect, Option, Order, Schema, pipe } from "effect";

import { splitFrontmatter } from "#/shared/lib/frontmatter.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

const ARTICLES = [":(glob)**/articles/*.md"];
const READ_CONCURRENCY = 16;

const Article = Schema.Struct({
  emoji: Schema.String,
  topics: Schema.Array(Schema.String),
  published: Schema.Boolean,
});
const decodeArticle = Schema.decodeUnknownOption(Article);

const articleAt = Effect.fn("articleAt")(function* articleAt(
  root: string,
  file: string,
  published: boolean,
) {
  const files = yield* RepositoryFiles;
  const source = yield* files.readFile(files.join(root, file));
  return pipe(
    source,
    Option.flatMap(splitFrontmatter),
    Option.flatMap(({ fields }) => decodeArticle(fields)),
    Option.filter((article) => article.published === published),
    Option.map(() => file),
  );
});

const articlesIn = Effect.fn("articlesIn")(function* articlesIn(root: string, published: boolean) {
  const files = yield* RepositoryFiles;
  const candidates = yield* files.matchingFiles(root, ARTICLES);
  const found = yield* Effect.forEach(candidates, (file) => articleAt(root, file, published), {
    concurrency: READ_CONCURRENCY,
  });
  return pipe(Arr.getSomes(found), Arr.sortBy(Order.String));
});

export const publishedArticlesIn = (root: string): ReturnType<typeof articlesIn> =>
  articlesIn(root, true);

export const draftArticlesIn = (root: string): ReturnType<typeof articlesIn> =>
  articlesIn(root, false);
