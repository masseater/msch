import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

/**
 * Extension of documents scanned for references.
 * @hime5 msch.markdown-texts.markdown
 */
const MARKDOWN = ".md";

/**
 * Fixture directories whose Markdown breaks rules on purpose and is skipped.
 * @hime5 msch.markdown-texts.fixture
 */
const FIXTURE = /(?:^|\/)fixtures\//u;

/**
 * How many Markdown documents are read at once.
 * @hime5 msch.markdown-texts.read-concurrency
 */
const READ_CONCURRENCY = 16;

/**
 * A tracked Markdown document with its path and contents.
 * @internal
 */
export interface MarkdownText {
  readonly file: string;
  readonly source: string;
}

/**
 * Reads every tracked Markdown document outside fixtures, for checks that inspect references in
 * them.
 * @internal
 */
export const markdownTexts = Effect.fn("markdownTexts")(function* markdownTexts(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const documents = pipe(
    listed,
    Arr.filter((file) => Str.endsWith(MARKDOWN)(file) && !FIXTURE.test(file)),
    Arr.map((file) => files.join(root, file)),
  );
  const read = yield* Effect.forEach(
    documents,
    (file) =>
      Effect.map(
        files.readFile(file),
        Option.map((source): MarkdownText => ({ file, source })),
      ),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.getSomes(read);
});
