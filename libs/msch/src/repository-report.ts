import { sortProblems } from "@r_masseater/repo-kit/problem";
import { withSharedListings } from "@r_masseater/repo-kit/shared-listings";
import { Effect } from "effect";

import { writeJsonProblems } from "#/output.ts";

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
