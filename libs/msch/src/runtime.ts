import type { NodeServices } from "@effect/platform-node/NodeServices";
import { runMainWith } from "@r_masseater/node-repo/node-main";
import { nodeRepositoryFiles } from "@r_masseater/repo-kit/node-repository-files";
import type { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import type { Effect } from "effect";
import type { HttpClient } from "effect/http";

/** @internal */
export const runCli =
  (name: string) =>
  <Value, Failure>(
    program: Effect.Effect<Value, Failure, RepositoryFiles | NodeServices | HttpClient.HttpClient>,
  ): void => {
    runMainWith({ serviceName: name, services: nodeRepositoryFiles })(program);
  };
