import { Array as Arr, Effect, Option, Order, Schema, pipe } from "effect";

import { splitFrontmatter } from "#/shared/lib/frontmatter.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

const ARTICLES = [":(glob)**/articles/*.md"];
const READ_CONCURRENCY = 16;

const PublishedArticle = Schema.Struct({
  emoji: Schema.String,
  topics: Schema.Array(Schema.String),
  published: Schema.Literal(true),
});
const isPublishedArticle = Schema.is(PublishedArticle);

const publishedAt = Effect.fn("publishedAt")(function* publishedAt(root: string, file: string) {
  const files = yield* RepositoryFiles;
  const source = yield* files.readFile(files.join(root, file));
  return pipe(
    source,
    Option.flatMap(splitFrontmatter),
    Option.filter(({ fields }) => isPublishedArticle(fields)),
    Option.map(() => file),
  );
});

export const publishedArticlesIn = Effect.fn("publishedArticlesIn")(function* publishedArticlesIn(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const candidates = yield* files.matchingFiles(root, ARTICLES);
  const published = yield* Effect.forEach(candidates, (file) => publishedAt(root, file), {
    concurrency: READ_CONCURRENCY,
  });
  return pipe(Arr.getSomes(published), Arr.sortBy(Order.String));
});
