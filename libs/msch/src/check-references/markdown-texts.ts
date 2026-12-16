import { segments } from "@r_masseater/quinvaro/path";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

/** @hime5 msch.markdown-texts.markdown */
const MARKDOWN = ".md";

/** @hime5 msch.markdown-texts.fixture */
const FIXTURE = "fixtures";

/** @hime5 msch.markdown-texts.read-concurrency */
const READ_CONCURRENCY = 16;

/**
 * @hime5 msch.markdown-texts.markdown-text
 * @internal
 */
export interface MarkdownText {
  readonly file: string;
  readonly source: string;
}

const isFixture = (file: string): boolean => Arr.contains(segments(file), FIXTURE);

/** @internal */
export const markdownTexts = Effect.fn("markdownTexts")(function* markdownTexts(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const documents = pipe(
    listed,
    Arr.filter((file) => Str.endsWith(MARKDOWN)(file) && !isFixture(file)),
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
