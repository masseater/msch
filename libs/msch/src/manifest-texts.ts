import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { baseName } from "@r_masseater/quinvaro/path";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

/** @hime5 msch.manifest-texts.read-concurrency */
const READ_CONCURRENCY = 16;

/**
 * @hime5 msch.manifest-texts.manifest-text
 * @internal
 */
export interface ManifestText {
  readonly file: string;
  readonly text: string;
}

/** @internal */
export const manifestTexts = Effect.fn("manifestTexts")(function* manifestTexts(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const names = pipe(
    listed,
    Arr.filter((name) => baseName(name) === PACKAGE_JSON_FILE),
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
