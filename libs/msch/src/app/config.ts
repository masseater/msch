import { RepositoryFiles, nodeRepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option, Schema, String as Str } from "effect";
import type { UserConfig } from "vite-plus";

import { workspaceSettings } from "#/features/build-workspace-settings/index.ts";
import { cargoInputs } from "#/features/derive-cargo-inputs/index.ts";

import { configOf } from "./repository-config.ts";
import type { RepositoryOptions } from "./repository-config.ts";
import type { CargoInputs } from "./repository-tasks.ts";

export type { AddedOverride, RepositoryOptions } from "./repository-config.ts";

/**
 * Rust manifest whose presence at the root makes the config add Cargo inputs to tasks.
 * @hime5 msch.config.cargo-manifest
 */
const CARGO_MANIFEST = "Cargo.toml";

/** Reads Cargo inputs when the repository root has a Rust manifest. */
const derivedCargo = Effect.fn("derivedCargo")(function* derivedCargo(root: string) {
  const files = yield* RepositoryFiles;
  const present = yield* files.exists(files.join(root, CARGO_MANIFEST));
  if (!present) {
    return Option.none<CargoInputs>();
  }
  const inputs = yield* Effect.promise(() => cargoInputs({ directory: root }));
  return Option.some(inputs);
});

/** Part of package.json read to name the repository. */
const Manifest = Schema.fromJsonString(Schema.Struct({ name: Schema.String }));

/** Reads the package name at the repository root, used to key the remote cache. */
const repositoryName = Effect.fn("repositoryName")(function* repositoryName(root: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, "package.json"));
  const manifest = yield* text.pipe(
    Option.getOrElse(() => "{}"),
    Schema.decodeEffect(Manifest),
    Effect.orDie,
  );
  return manifest.name;
});

/**
 * Appends the repository's package name to the shared remote cache base so repositories do not
 * share entries.
 */
const remoteCacheOf = Effect.fn("remoteCacheOf")(function* remoteCacheOf(
  root: string,
  base: string,
) {
  const name = yield* repositoryName(root);
  return `${Str.replace(/\/+$/u, "")(base)}/${encodeURIComponent(name)}`;
});

/** Task runner settings a repository passes to its config. */
type RunOptions = NonNullable<RepositoryOptions["run"]>;

/** Replaces the remote cache base with the repository's own URL when one is given. */
const derivedRun = (
  root: string,
  run: RunOptions,
): Effect.Effect<RunOptions, never, RepositoryFiles> =>
  Option.fromNullishOr(run.remoteCache).pipe(
    Option.match({
      onNone: () => Effect.succeed(run),
      onSome: (base) =>
        remoteCacheOf(root, base).pipe(Effect.map((remoteCache) => ({ ...run, remoteCache }))),
    }),
  );

/**
 * Builds the Vite+ config from the options and what is found on disk: workspaces, Cargo and the
 * remote cache.
 */
const derivedConfig = Effect.fn("derivedConfig")(function* derivedConfig({
  root,
  run = {},
  ...options
}: RepositoryOptions) {
  const workspace = yield* Effect.promise(() => workspaceSettings({ root }));
  const cargo = yield* derivedCargo(root);
  const derived = yield* derivedRun(root, run);
  return configOf({ ...options, run: derived, workspace, cargo });
});

/** Entry point a root vite.config.ts calls to get the whole repository config. */
export const repositoryConfig = (options: RepositoryOptions): Promise<UserConfig> =>
  Effect.runPromise(derivedConfig(options).pipe(Effect.provide(nodeRepositoryFiles)));
