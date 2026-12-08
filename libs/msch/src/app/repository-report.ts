import { sortProblems } from "@r_masseater/repo-kit/problem";
import type { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect } from "effect";
import type { Stdio } from "effect";

import { writeJsonProblems, writeProblems } from "#/shared/lib/output.ts";

import { checkAll } from "./all-checks.ts";

/**
 * Runs every check on the repository and prints the sorted findings as JSON.
 * @internal
 */
export const writeJson: (
  root: string,
) => Effect.Effect<
  Effect.Success<ReturnType<typeof writeJsonProblems>>,
  Effect.Error<ReturnType<typeof checkAll> | ReturnType<typeof writeJsonProblems>>,
  Effect.Services<ReturnType<typeof checkAll> | ReturnType<typeof writeJsonProblems>>
> = Effect.fn("writeJson")(function* writeJson(root: string) {
  const found = yield* checkAll(root);
  return yield* writeJsonProblems(sortProblems(found));
});

/**
 * Runs every check on the repository, prints the sorted findings for people and returns how many
 * there were.
 * @internal
 */
export const reportProblemCount: (
  root: string,
) => Effect.Effect<
  number,
  Effect.Error<ReturnType<typeof checkAll>>,
  Effect.Services<ReturnType<typeof checkAll>> | RepositoryFiles | Stdio.Stdio
> = Effect.fn("reportProblemCount")(function* reportProblemCount(root: string) {
  const found = yield* checkAll(root);
  const problems = sortProblems(found);
  yield* writeProblems(root)(problems);
  return problems.length;
});
