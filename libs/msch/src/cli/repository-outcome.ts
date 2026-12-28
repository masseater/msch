import { TOOL_NAME } from "@r_masseater/msch-vocabulary";
import {
  nodeRepositoryFiles,
  nodeServicesLayer,
} from "@r_masseater/repo-kit/node-repository-files";
import { toolFailed } from "@r_masseater/vpa";
import type { installAll, mergeOutcomes } from "@r_masseater/vpa";
import { Effect } from "effect";
import { FetchHttpClient } from "effect/http";

import { foundOutcome } from "#/outcome/index.ts";
import { checkWorkTree } from "#/work-tree-checks/index.ts";

type Outcome = ReturnType<typeof mergeOutcomes>;

type ToolError = Effect.Error<typeof installAll>;

/** @internal */
export const repositoryOutcome = (root: string): Effect.Effect<Outcome, ToolError> =>
  checkWorkTree(root).pipe(
    Effect.flatMap((found) => foundOutcome(root, found)),
    Effect.provide([nodeRepositoryFiles, nodeServicesLayer, FetchHttpClient.layer]),
    Effect.mapError(toolFailed(TOOL_NAME)),
  );
