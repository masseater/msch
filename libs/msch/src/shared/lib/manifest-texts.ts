import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

/**
 * Recognizes a package manifest by its path.
 * @hime5 msch.manifest-texts.manifest
 */
const MANIFEST = /(?:^|\/)package\.json$/u;

/**
 * How many package manifests are read at once.
 * @hime5 msch.manifest-texts.read-concurrency
 */
const READ_CONCURRENCY = 16;

/**
 * Raw text of one package manifest with the file it came from.
 * @internal
 */
export interface ManifestText {
  readonly file: string;
  readonly text: string;
}

/**
 * Reads every package manifest tracked in the repository.
 * @internal
 */
export const manifestTexts = Effect.fn("manifestTexts")(function* manifestTexts(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const names = pipe(
    listed,
    Arr.filter((name) => MANIFEST.test(name)),
  );
  const read = yield* Effect.forEach(
    names,
    (file) =>
      Effect.map(
        files.readFile(files.join(root, file)),
        Option.map((text): ManifestText => ({ file, text })),
      ),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.getSomes(read);
});
