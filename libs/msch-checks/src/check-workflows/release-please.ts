import { baseName } from "@r_masseater/quinvaro";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.release-please.rule */
const RULE: RuleName = "release-please";

/** @hime5 msch.release-please.file-pattern */
const RELEASE_PLEASE_FILES = new Set([
  "release-please-config.json",
  ".release-please-manifest.json",
]);

/** @hime5 msch.release-please.file-start */
const FILE_START = 1;

/** @hime5 msch.release-please.message */
const MESSAGE =
  "releases with release-please. `msch publish propose` already opens the release pull request that raises the versions by Conventional Commits, and after it merges `msch publish dispatch` publishes every workspace whose version is not out yet. Remove these files.";

/** @internal */
export const checkReleasePlease = Effect.fn(function* checkReleasePlease(root: string) {
  const files = yield* RepositoryFiles;
  const names = yield* files.listedFiles(root);
  return pipe(
    names,
    Arr.filter((name) => RELEASE_PLEASE_FILES.has(baseName(name))),
    Arr.map((name): Problem => ({
      file: files.join(root, name),
      line: FILE_START,
      column: FILE_START,
      rule: RULE,
      message: MESSAGE,
    })),
  );
});
