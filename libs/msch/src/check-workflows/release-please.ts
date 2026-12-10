import { baseName } from "@r_masseater/path-kit";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";

/** @hime5 msch.release-please.rule */
const RULE: RuleName = "release-please";

/** @hime5 msch.release-please.file-pattern */
const RELEASE_PLEASE_FILES = new Set([
  "release-please-config.json",
  ".release-please-manifest.json",
]);

/** @hime5 msch.release-please.first */
const FIRST = 1;

/** @hime5 msch.release-please.message */
const MESSAGE =
  "releases with release-please. Releases are manual: bump the version in a PR, then run the publish workflow, which runs `msch publish` for the workspace.";

/** @internal */
export const checkReleasePlease = Effect.fn("checkReleasePlease")(function* checkReleasePlease(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const names = yield* files.listedFiles(root);
  return pipe(
    names,
    Arr.filter((name) => RELEASE_PLEASE_FILES.has(baseName(name))),
    Arr.map((name): Problem => ({
      file: files.join(root, name),
      line: FIRST,
      column: FIRST,
      rule: RULE,
      message: MESSAGE,
    })),
  );
});
