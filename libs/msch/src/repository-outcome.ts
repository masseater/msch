import { layer as platformLayer } from "@effect/platform-node/NodeServices";
import { nodeRepositoryFiles } from "@r_masseater/repo-kit/node-repository-files";
import { toolFailed } from "@r_masseater/vpa";
import type { installAll, mergeOutcomes } from "@r_masseater/vpa";
import { Effect } from "effect";
import { FetchHttpClient } from "effect/http";

import { checkWorkTree } from "./check-work-tree.ts";
import { foundOutcome } from "./found-outcome.ts";
import { TOOL_NAME } from "./tool-name.ts";

type Outcome = ReturnType<typeof mergeOutcomes>;

type ToolError = Effect.Error<typeof installAll>;

/** @internal */
export const repositoryOutcome = (root: string): Effect.Effect<Outcome, ToolError> =>
  checkWorkTree(root).pipe(
    Effect.flatMap((found) => foundOutcome(root, found)),
    Effect.provide([nodeRepositoryFiles, platformLayer, FetchHttpClient.layer]),
    Effect.mapError(toolFailed(TOOL_NAME)),
  );
