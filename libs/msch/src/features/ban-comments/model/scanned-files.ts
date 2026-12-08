import { matcher } from "@r_masseater/path-kit";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, HashSet, pipe } from "effect";

import { exempt } from "#/shared/config/index.ts";

/** @hime5 msch.scanned-files.vendored-pathspec Git pathspec selecting files marked as vendored in gitattributes. */
const VENDORED_PATHSPEC = ":(attr:linguist-vendored)";

export interface Listed {
  readonly name: string;
  readonly file: string;
}

export const scannedFiles = Effect.fn("scannedFiles")(function* scannedFiles(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const generated = yield* files.generatedFiles(root);
  const vendored = yield* files.matchingFiles(root, [VENDORED_PATHSPEC]);
  const isIgnored = matcher(exempt);
  const skipped = HashSet.fromIterable([
    ...generated,
    ...pipe(
      vendored,
      Arr.map((name) => files.join(root, name)),
    ),
  ]);
  return pipe(
    listed,
    Arr.filter((name) => !isIgnored(name)),
    Arr.map((name): Listed => ({ name, file: files.join(root, name) })),
    Arr.filter(({ file }) => !HashSet.has(skipped, file)),
  );
});
