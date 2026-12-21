import { sortProblems } from "@r_masseater/repo-kit/problem";
import type { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { withSharedListings } from "@r_masseater/repo-kit/shared-listings";
import { Effect } from "effect";
import type { Stdio } from "effect";

import { writeJsonProblems, writeProblems } from "#/output.ts";

import { checkAll } from "./all-checks.ts";

/** @internal */
export const writeJson: (
  root: string,
) => Effect.Effect<
  Effect.Success<ReturnType<typeof writeJsonProblems>>,
  Effect.Error<ReturnType<typeof checkAll> | ReturnType<typeof writeJsonProblems>>,
  Effect.Services<ReturnType<typeof checkAll> | ReturnType<typeof writeJsonProblems>>
> = Effect.fn(function* writeJson(root: string) {
  const found = yield* withSharedListings(checkAll(root));
  return yield* writeJsonProblems(sortProblems(found));
});

/** @internal */
export const reportProblemCount: (
  root: string,
) => Effect.Effect<
  number,
  Effect.Error<ReturnType<typeof checkAll>>,
  Effect.Services<ReturnType<typeof checkAll>> | RepositoryFiles | Stdio.Stdio
> = Effect.fn(function* reportProblemCount(root: string) {
  const found = yield* withSharedListings(checkAll(root));
  const problems = sortProblems(found);
  yield* writeProblems(root)(problems);
  return problems.length;
});
