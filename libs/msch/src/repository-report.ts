import { sortProblems } from "@r_masseater/repo-kit/problem";
import { withSharedListings } from "@r_masseater/repo-kit/shared-listings";
import { Array as Arr, Effect } from "effect";

import { writeJsonProblems } from "#/output.ts";

import { checkWorkTree } from "./check-work-tree.ts";
import { checkHistory } from "./history-checks.ts";

const checked = Effect.fn(function* checked(root: string, history: boolean) {
  if (!history) {
    return yield* checkWorkTree(root);
  }
  const found = yield* Effect.all([checkHistory(root), checkWorkTree(root)], {
    concurrency: "unbounded",
  });
  return Arr.flatten(found);
});

/** @internal */
export const writeJson = Effect.fn(function* writeJson(root: string, history: boolean) {
  const found = yield* withSharedListings(checked(root, history));
  return yield* writeJsonProblems(sortProblems(found));
});
