import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

import { listedFiles, scanText } from "#/shared/lib/scanned-files.ts";
import type { Listed } from "#/shared/lib/scanned-files.ts";
import { positionOf } from "#/shared/lib/text-position.ts";

/**
 * Files that can declare dependency sources: package.json and pnpm-workspace.yaml.
 * @hime5 msch.git-subpath.dependency-file
 */
const DEPENDENCY_FILE = /(?:^|\/)(?:package\.json|pnpm-workspace\.ya?ml)$/u;

/**
 * Git dependency specifier that selects a subdirectory with a path: fragment.
 * @hime5 msch.git-subpath.git-subpath-pattern
 */
const GIT_SUBPATH = /(?<![^\s"':])[^\s"'#]+#(?:[^\s"'&]*&)*path:[^\s"']*/gu;

/**
 * Rule name under which git subdirectory dependencies are reported.
 * @hime5 msch.git-subpath.rule
 */
const RULE: RuleName = "git-subpath-dependency";

/**
 * Offset used when a match carries no index.
 * @hime5 msch.git-subpath.whole-match
 */
const WHOLE_MATCH = 0;

/** Reports one git subdirectory specifier found in a file at its position. */
const problemAt =
  ({ file }: Listed, source: string) =>
  (found: RegExpMatchArray): Problem => ({
    file,
    ...positionOf(source)(found.index ?? WHOLE_MATCH),
    rule: RULE,
    message: `Git subpath dependencies are banned. Publish the package to npm and depend on a released version instead of \`${Str.trim(found[WHOLE_MATCH])}\`.`,
  });

/** Reports every git subdirectory specifier in one file's text. */
const problemsIn = (entry: Listed, source: string): readonly Problem[] =>
  pipe(Arr.fromIterable(Str.matchAll(GIT_SUBPATH)(source)), Arr.map(problemAt(entry, source)));

/** Tells whether a listed file can declare dependency sources. */
const isDependencyFile = ({ name }: Listed): boolean => DEPENDENCY_FILE.test(name);

/**
 * Reports dependencies installed from a subdirectory of a git repository in the repository's
 * dependency files.
 * @internal
 */
export const checkGitSubpath = Effect.fn("checkGitSubpath")(function* checkGitSubpath(
  root: string,
) {
  const listed = yield* listedFiles(root);
  return yield* scanText(pipe(listed, Arr.filter(isDependencyFile)), problemsIn);
});
