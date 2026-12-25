import { sortProblems } from "@r_masseater/repo-kit/problem";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";

type Problem = Parameters<typeof describeFinding>[0];

/** @internal */
export const foundOutcome = Effect.fn(function* foundOutcome(
  root: string,
  found: readonly Problem[],
) {
  const files = yield* RepositoryFiles;
  return {
    findings: pipe(
      sortProblems(found),
      Arr.map(({ file, line, column, rule, message }) => ({
        file: files.relative(root, file),
        line,
        column,
        rule,
        message,
      })),
    ),
  };
});
