import { scanDependencySpecifiers } from "@r_masseater/msch-workspace/package";
import type { problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.git-subpath.rule */
const RULE: RuleName = "git-subpath-dependency";

/** @hime5 msch.git-subpath.step */
const STEP = 1;

/** @hime5 msch.git-subpath.path-param */
const PATH_PARAM = "path:";

const isGitSubpath = (specifier: string): boolean => {
  const hash = Str.indexOf("#")(specifier);
  if (Option.isNone(hash)) {
    return false;
  }
  const fragment = Str.slice(hash.value + STEP)(specifier);
  return pipe(Str.split("&")(fragment), Arr.some(Str.startsWith(PATH_PARAM)));
};

/** @internal */
export const checkGitSubpath = Effect.fn(function* checkGitSubpath(root: string) {
  return yield* scanDependencySpecifiers(root, {
    rule: RULE,
    matches: isGitSubpath,
    message: (entry) =>
      `Git subpath dependencies are banned. Publish the package to npm and depend on a released version instead of \`${Str.trim(entry.specifier)}\`.`,
    includeOverrides: true,
  });
});
