import { layer as platformLayer } from "@effect/platform-node/NodeServices";
import { nodeRepositoryFiles } from "@r_masseater/repo-kit/node-repository-files";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { withSharedListings } from "@r_masseater/repo-kit/shared-listings";
import { toolFailed } from "@r_masseater/vpa";
import type { installAll, mergeOutcomes } from "@r_masseater/vpa";
import { Array as Arr, Effect, pipe } from "effect";
import { FetchHttpClient } from "effect/http";

import { checkAll } from "./all-checks.ts";
import { TOOL_NAME } from "./tool-name.ts";

type Outcome = ReturnType<typeof mergeOutcomes>;

type ToolError = Effect.Error<typeof installAll>;

const outcomeOf = Effect.fn(function* outcomeOf(root: string) {
  const files = yield* RepositoryFiles;
  const found = yield* withSharedListings(checkAll(root));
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

/** @internal */
export const repositoryOutcome = (root: string): Effect.Effect<Outcome, ToolError> =>
  outcomeOf(root).pipe(
    Effect.provide([nodeRepositoryFiles, platformLayer, FetchHttpClient.layer]),
    Effect.mapError(toolFailed(TOOL_NAME)),
  );
