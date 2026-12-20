import { layer as fileSystemLayer } from "@effect/platform-node/NodeFileSystem";
import { layer as pathLayer } from "@effect/platform-node/NodePath";
import { nodeRepositoryFiles } from "@r_masseater/repo-kit/node-repository-files";
import { Effect } from "effect";

import { derivedConfig } from "./derived-config.ts";
import type { BuiltConfig, RepositoryOptions } from "./repository-config.ts";

/** @internal */
export const fullConfig = (options: RepositoryOptions): Promise<BuiltConfig> =>
  Effect.runPromise(
    derivedConfig(options).pipe(Effect.provide([nodeRepositoryFiles, fileSystemLayer, pathLayer])),
  );
