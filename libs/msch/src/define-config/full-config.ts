import { layer as fileSystemLayer } from "@effect/platform-node-shared/NodeFileSystem";
import { layer as pathLayer } from "@effect/platform-node-shared/NodePath";
import { nodeRepositoryFiles } from "@r_masseater/repo-kit/node-repository-files";
import { defineConfig, requestedKey } from "@r_masseater/vpa";
import { Array as Arr, Effect, Option, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import { derivedConfig } from "#/repository-config/index.ts";

/** @internal */
export const fullConfig = (
  root: string,
  given: UserConfig,
): Effect.Effect<UserConfig, Effect.Error<ReturnType<typeof derivedConfig>>> =>
  derivedConfig(root, given, pipe(requestedKey(), Option.map(Arr.of))).pipe(
    Effect.flatMap((config) => Effect.promise(() => defineConfig(config))),
    Effect.provide([nodeRepositoryFiles, fileSystemLayer, pathLayer]),
  );
