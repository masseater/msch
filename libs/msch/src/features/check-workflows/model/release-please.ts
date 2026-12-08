import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";

/**
 * Rule name findings about release-please files are reported under.
 * @hime5 msch.release-please.rule
 */
const RULE: RuleName = "release-please";

/**
 * Matches the config and manifest files release-please reads.
 * @hime5 msch.release-please.file-pattern
 */
const RELEASE_PLEASE_FILE = /(?:^|\/)(?:release-please-config|\.release-please-manifest)\.json$/u;

/**
 * Line and column a finding about a whole file points at.
 * @hime5 msch.release-please.first
 */
const FIRST = 1;

/**
 * Explains that releases are manual and go through the publish workflow instead of release-please.
 * @hime5 msch.release-please.message
 */
const MESSAGE =
  "releases with release-please. Releases are manual: bump the version in a PR, then run the publish workflow, which runs `msch publish` for the workspace.";

/**
 * Reports every release-please file in the repository, since releases go through msch publish.
 * @internal
 */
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
