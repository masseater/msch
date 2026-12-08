import { Array as Arr, Effect } from "effect";

import { checkAgentDocsLength } from "./agent-docs-length.ts";
import { checkClaudeLinks } from "./claude-link.ts";
import { checkDanglingLinks } from "./dangling-links.ts";
import { checkDeployedReadme } from "./deployed-readme.ts";
import { checkNestedDocs } from "./nested-docs.ts";
import { checkPublishedReadme } from "./published-readme.ts";
import { checkPublishedTests } from "./published-tests.ts";
import { checkRootDocs } from "./root-docs.ts";
import { checkRootReadme } from "./root-readme.ts";

/**
 * Runs every documentation placement and link check concurrently and merges their findings.
 * @internal
 */
export const checkDocPlacement = Effect.fn("checkDocPlacement")(function* checkDocPlacement(
  root: string,
) {
  const found = yield* Effect.all(
    [
      checkNestedDocs(root),
      checkClaudeLinks(root),
      checkRootReadme(root),
      checkRootDocs(root),
      checkAgentDocsLength(root),
      checkDanglingLinks(root),
      checkPublishedReadme(root),
      checkDeployedReadme(root),
      checkPublishedTests(root),
    ],
    { concurrency: "unbounded" },
  );
  return Arr.flatten(found);
});
