import type { NodeServices } from "@effect/platform-node/NodeServices";
import { runMainWith } from "@r_masseater/masseater-utils/node-main";
import type { Effect } from "effect";
import type { HttpClient } from "effect/http";

import { nodeRepositoryFiles } from "#/shared/lib/repository-files.ts";
import type { RepositoryFiles } from "#/shared/lib/repository-files.ts";

/** @internal */
export const runCli =
  (name: string) =>
  <Value, Failure>(
    program: Effect.Effect<Value, Failure, RepositoryFiles | NodeServices | HttpClient.HttpClient>,
  ): void => {
    runMainWith({ serviceName: name, services: nodeRepositoryFiles })(program);
  };
