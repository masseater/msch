import { matcher } from "@r_masseater/path-kit";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, HashSet, pipe } from "effect";

import { exempt } from "#/shared/config/index.ts";

/**
 * Git pathspec selecting files marked as vendored in gitattributes.
 * @hime5 msch.scanned-files.vendored-pathspec
 */
const VENDORED_PATHSPEC = ":(attr:linguist-vendored)";

/** A tracked file the comment check reads, by repository-relative and absolute path. */
export interface Listed {
  readonly name: string;
  readonly file: string;
}

/** Tracked files the comment check reads, leaving out generated, vendored and exempt ones. */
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
