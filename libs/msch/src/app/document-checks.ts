import { Array as Arr, Effect } from "effect";

import { checkMarkdownDirectives } from "#/features/check-markdown-directives/index.ts";
import { checkOwnerMarkers } from "#/features/check-owner-markers/index.ts";
import { checkOwnerNames } from "#/features/check-owner-names/index.ts";
import { checkOwnerPrinciples } from "#/features/check-owner-principles/index.ts";
import { checkHiddenUnicode } from "#/features/find-invisible-characters/index.ts";

/** @internal */
export const checkDocuments = Effect.fn("checkDocuments")(function* checkDocuments(root: string) {
  const found = yield* Effect.all(
    [
      checkHiddenUnicode(root),
      checkMarkdownDirectives(root),
      checkOwnerMarkers(root),
      checkOwnerNames(root),
      checkOwnerPrinciples(root),
    ],
    { concurrency: "unbounded" },
  );
  return Arr.flatten(found);
});
