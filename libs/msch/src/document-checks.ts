import { Array as Arr, Effect } from "effect";

import { checkMarkdownDirectives } from "#/check-markdown-directives/index.ts";
import { checkOwnerNames } from "#/check-owner-names/index.ts";
import { checkHiddenUnicode } from "#/find-invisible-characters/index.ts";

/** @internal */
export const checkDocuments = Effect.fn("checkDocuments")(function* checkDocuments(root: string) {
  const found = yield* Effect.all(
    [checkHiddenUnicode(root), checkMarkdownDirectives(root), checkOwnerNames(root)],
    { concurrency: "unbounded" },
  );
  return Arr.flatten(found);
});
