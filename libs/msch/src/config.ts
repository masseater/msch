import { nodeRepositoryFiles } from "@r_masseater/repo-kit/node-repository-files";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option, Schema, String as Str } from "effect";
import type { UserConfig } from "vite-plus";

import { workspaceSettings } from "#/build-workspace-settings/index.ts";
import { cargoInputs } from "#/derive-cargo-inputs/index.ts";
import { unitPathsOf } from "#/run-changed/index.ts";

import { packageUnitsOf } from "./package-units.ts";
import { configOf } from "./repository-config.ts";
import type { RepositoryOptions } from "./repository-config.ts";
import type { CargoInputs } from "./repository-tasks.ts";

export type { AddedOverride, RepositoryOptions } from "./repository-config.ts";

/** @hime5 msch.config.cargo-manifest */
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

/** @hime5 msch.config.manifest */
const Manifest = Schema.fromJsonString(Schema.Struct({ name: Schema.String }));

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

/** @hime5 msch.config.start */
const START = 0;

/** @hime5 msch.config.slash */
const SLASH = "/";

const remoteCacheOf = Effect.fn("remoteCacheOf")(function* remoteCacheOf(
  root: string,
  base: string,
) {
  const name = yield* repositoryName(root);
  let trimmed = base;
  while (Str.endsWith(SLASH)(trimmed)) {
    trimmed = Str.slice(START, -SLASH.length)(trimmed);
  }
  return `${trimmed}/${encodeURIComponent(name)}`;
});

type RunOptions = NonNullable<RepositoryOptions["run"]>;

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

const derivedConfig = Effect.fn("derivedConfig")(function* derivedConfig({
  root,
  run = {},
  ...options
}: RepositoryOptions) {
  const workspace = yield* Effect.promise(() => workspaceSettings({ root }));
  const cargo = yield* derivedCargo(root);
  const derived = yield* derivedRun(root, run);
  const units = yield* unitPathsOf(root);
  const { compat, treeShaking } = yield* packageUnitsOf(root, units);
  return configOf({ ...options, run: derived, workspace, cargo, units, compat, treeShaking });
});

export const repositoryConfig = (options: RepositoryOptions): Promise<UserConfig> =>
  Effect.runPromise(derivedConfig(options).pipe(Effect.provide(nodeRepositoryFiles)));
