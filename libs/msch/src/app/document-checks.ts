import { Array as Arr, Effect } from "effect";

import { checkMarkdownDirectives } from "#/features/check-markdown-directives/index.ts";
import { checkOwnerNames } from "#/features/check-owner-names/index.ts";
import { checkHiddenUnicode } from "#/features/find-invisible-characters/index.ts";

/**
 * Runs the checks on documents for hidden Unicode, Markdown directives and owner names, and merges
 * their problems.
 * @internal
 */
export const checkDocuments = Effect.fn("checkDocuments")(function* checkDocuments(root: string) {
  const found = yield* Effect.all(
    [checkHiddenUnicode(root), checkMarkdownDirectives(root), checkOwnerNames(root)],
    { concurrency: "unbounded" },
  );
  return Arr.flatten(found);
});
