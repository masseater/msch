import { layer as fileSystemLayer } from "@effect/platform-node/NodeFileSystem";
import { layer as pathLayer } from "@effect/platform-node/NodePath";
import { nodeRepositoryFiles } from "@r_masseater/repo-kit/node-repository-files";
import { defineConfig } from "@r_masseater/vpa";
import { Effect } from "effect";
import type { UserConfig } from "vite-plus";

import { derivedConfig } from "./derived-config.ts";

/** @internal */
export const fullConfig = (root: string, given: UserConfig): Promise<UserConfig> =>
  Effect.runPromise(
    derivedConfig(root, given).pipe(
      Effect.map((config) => defineConfig(config)),
      Effect.provide([nodeRepositoryFiles, fileSystemLayer, pathLayer]),
    ),
  );
