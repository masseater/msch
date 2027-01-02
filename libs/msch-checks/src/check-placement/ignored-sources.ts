import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Predicate, String as Str, pipe } from "effect";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.ignored-sources.rule */
const RULE: RuleName = "ignored-sources";

/** @hime5 msch.ignored-sources.cache-tag */
const CACHE_TAG = "CACHEDIR.TAG";

/** @hime5 msch.ignored-sources.sources */
const SOURCES = [
  ":(glob)**/src/**",
  `:(glob)**/${CACHE_TAG}`,
  ":(exclude,glob)**/node_modules/**",
  ":(exclude,glob)**/.*/**",
];

/** @hime5 msch.ignored-sources.file-start */
const FILE_START = 1;

/** @hime5 msch.ignored-sources.message */
const MESSAGE =
  "is under src/ but .gitignore ignores it, so verify passes here while the file never reaches the commit. Narrow the pattern in .gitignore.";

const withoutCaches = (ignored: readonly string[]): readonly string[] => {
  const caches = pipe(
    ignored,
    Arr.filter(Str.endsWith(`/${CACHE_TAG}`)),
    Arr.map(Str.replace(CACHE_TAG, "")),
  );
  const isCached = (file: string): boolean =>
    pipe(
      caches,
      Arr.some((cache) => Str.startsWith(cache)(file)),
    );
  return pipe(ignored, Arr.filter(Predicate.not(isCached)));
};

/** @internal */
export const checkIgnoredSources = Effect.fn(function* checkIgnoredSources(root: string) {
  const files = yield* RepositoryFiles;
  const ignored = yield* files.ignoredFiles(root, SOURCES);
  return pipe(
    withoutCaches(ignored),
    Arr.map((file): Problem => ({
      file: files.join(root, file),
      line: FILE_START,
      column: FILE_START,
      rule: RULE,
      message: MESSAGE,
    })),
  );
});
