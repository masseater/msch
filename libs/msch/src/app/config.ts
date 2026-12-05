import { Effect, Option } from "effect";
import type { UserConfig } from "vite-plus";

import { workspaceSettings } from "#/features/build-workspace-settings/index.ts";
import { cargoInputs } from "#/features/derive-cargo-inputs/index.ts";
import { RepositoryFiles, nodeRepositoryFiles } from "#/shared/lib/repository-files.ts";

import { configOf } from "./repository-config.ts";
import type { RepositoryOptions } from "./repository-config.ts";
import type { CargoInputs } from "./repository-tasks.ts";

export type { AddedOverride, RepositoryOptions } from "./repository-config.ts";

const CARGO_MANIFEST = "Cargo.toml";

const derivedCargo = Effect.fn("derivedCargo")(function* derivedCargo(root: string) {
  const files = yield* RepositoryFiles;
  const present = yield* files.exists(files.join(root, CARGO_MANIFEST));
  if (!present) {
    return Option.none<CargoInputs>();
  }
  const inputs = yield* Effect.promise(() => cargoInputs({ directory: root }));
  return Option.some(inputs);
});

const derivedConfig = Effect.fn("derivedConfig")(function* derivedConfig({
  root,
  ...options
}: RepositoryOptions) {
  const workspace = yield* Effect.promise(() => workspaceSettings({ root }));
  const cargo = yield* derivedCargo(root);
  return configOf({ ...options, workspace, cargo });
});

export const repositoryConfig = (options: RepositoryOptions): Promise<UserConfig> =>
  Effect.runPromise(derivedConfig(options).pipe(Effect.provide(nodeRepositoryFiles)));
