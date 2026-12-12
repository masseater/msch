import { Array as Arr, Effect } from "effect";

import { checkColocatedGitPatterns } from "./colocated-git-patterns.ts";
import { checkColocatedTests } from "./colocated-tests.ts";
import { checkDocPlacement } from "./doc-placement.ts";
import { checkDocsMirror } from "./docs-mirror.ts";
import { checkIgnoredSources } from "./ignored-sources.ts";
import { checkPublicEntries } from "./public-entries.ts";
import { checkRustTests } from "./rust-tests.ts";
import { checkSourceAliases } from "./source-aliases.ts";
import { checkTestFixtures } from "./test-fixtures.ts";

/** @internal */
export const checkPlacement = Effect.fn("checkPlacement")(function* checkPlacement(root: string) {
  const found = yield* Effect.all(
    [
      checkDocPlacement(root),
      checkColocatedTests(root),
      checkPublicEntries(root),
      checkRustTests(root),
      checkSourceAliases(root),
      checkColocatedGitPatterns(root),
      checkIgnoredSources(root),
      checkDocsMirror(root),
      checkTestFixtures(root),
    ],
    { concurrency: "unbounded" },
  );
  return Arr.flatten(found);
});
