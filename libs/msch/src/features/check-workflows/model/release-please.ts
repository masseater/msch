import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";

/** @hime5 msch.release-please.rule Rule name findings about release-please files are reported under. */
const RULE: RuleName = "release-please";

/** @hime5 msch.release-please.file-pattern Matches the config and manifest files release-please reads. */
const RELEASE_PLEASE_FILE = /(?:^|\/)(?:release-please-config|\.release-please-manifest)\.json$/u;

/** @hime5 msch.release-please.first Line and column a finding about a whole file points at. */
const FIRST = 1;

/** @hime5 msch.release-please.message Explains that releases are manual and go through the publish workflow instead of release-please. */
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
    Arr.filter((name) => RELEASE_PLEASE_FILE.test(name)),
    Arr.map((name): Problem => ({
      file: files.join(root, name),
      line: FIRST,
      column: FIRST,
      rule: RULE,
      message: MESSAGE,
    })),
  );
});
