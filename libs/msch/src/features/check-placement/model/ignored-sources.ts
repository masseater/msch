import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";

/** @hime5 msch.ignored-sources.rule Name under which files under src/ that .gitignore hides are reported. */
const RULE: RuleName = "ignored-sources";

/** @hime5 msch.ignored-sources.sources Pathspecs of every file under a src/ folder, leaving node_modules out. */
const SOURCES = [":(glob)**/src/**", ":(exclude,glob)**/node_modules/**"];

/** @hime5 msch.ignored-sources.first Line and column findings point at, since an ignored file is reported as a whole. */
const FIRST = 1;

/** @hime5 msch.ignored-sources.message Advice given for a source file that passes verify locally but never reaches a commit. */
const MESSAGE =
  "is under src/ but .gitignore ignores it, so verify passes here while the file never reaches the commit. Narrow the pattern in .gitignore.";

/** @internal */
export const checkIgnoredSources = Effect.fn("checkIgnoredSources")(function* checkIgnoredSources(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const ignored = yield* files.ignoredFiles(root, SOURCES);
  return pipe(
    ignored,
    Arr.map((file): Problem => ({
      file: files.join(root, file),
      line: FIRST,
      column: FIRST,
      rule: RULE,
      message: MESSAGE,
    })),
  );
});
