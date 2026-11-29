import { runMainWith } from "@r_masseater/masseater-utils/node-main";
import type { Effect, FileSystem, Path, Stdio } from "effect";
import type { HttpClient } from "effect/http";
import type { ChildProcessSpawner } from "effect/process";

import { nodeRepositoryFiles } from "#/shared/lib/repository-files.ts";
import type { RepositoryFiles } from "#/shared/lib/repository-files.ts";

/** @internal */
export const runCli =
  (name: string) =>
  <Value, Failure>(
    program: Effect.Effect<
      Value,
      Failure,
      | RepositoryFiles
      | Stdio.Stdio
      | FileSystem.FileSystem
      | Path.Path
      | ChildProcessSpawner.ChildProcessSpawner
      | HttpClient.HttpClient
    >,
  ): void => {
    runMainWith({ serviceName: name, services: nodeRepositoryFiles })(program);
  };
