import { nodeRepositoryFiles } from "@r_masseater/repo-kit/node-repository-files";
import { Effect } from "effect";

import { derivedConfig } from "./derived-config.ts";
import type { configOf, RepositoryOptions } from "./repository-config.ts";

export type { AddedOverride, RepositoryOptions } from "./repository-config.ts";

export const repositoryConfig = (
  options: RepositoryOptions,
): Promise<ReturnType<typeof configOf>> =>
  Effect.runPromise(derivedConfig(options).pipe(Effect.provide(nodeRepositoryFiles)));
