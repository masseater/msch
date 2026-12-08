import { workspaceClosure } from "@r_masseater/repo-kit/project";
import { RepositoryFiles, nodeRepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Config, Effect, Option, Schema, String as Str, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import { workspaceSettings } from "#/features/build-workspace-settings/index.ts";
import { cargoInputs } from "#/features/derive-cargo-inputs/index.ts";
import { isChecked } from "#/features/publish-workspace/index.ts";
import { unitPathsOf } from "#/features/run-changed/index.ts";
import type { UnitPaths } from "#/features/run-changed/index.ts";

import { configOf } from "./repository-config.ts";
import type { RepositoryOptions } from "./repository-config.ts";
import type { CargoInputs, CompatUnits, CompatWorkspace } from "./repository-tasks.ts";

export type { AddedOverride, RepositoryOptions } from "./repository-config.ts";

/** @hime5 msch.config.cargo-manifest Rust manifest whose presence at the root makes the config add Cargo inputs to tasks. */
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

const remoteCacheOf = Effect.fn("remoteCacheOf")(function* remoteCacheOf(
  root: string,
  base: string,
) {
  const name = yield* repositoryName(root);
  return `${Str.replace(/\/+$/u, "")(base)}/${encodeURIComponent(name)}`;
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

/** @hime5 msch.config.root-unit Name of the unit that holds the files outside every workspace, which has no package to check for compatibility. */
const ROOT_UNIT = ".";

const unrelatedTo = Effect.fn("unrelatedTo")(function* unrelatedTo(
  root: string,
  members: readonly string[],
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const closure = yield* workspaceClosure(files.join(root, directory));
  const related = pipe(
    closure,
    Arr.map((reached) => files.relative(root, reached)),
  );
  const unrelated = pipe(
    members,
    Arr.filter((member) => !Arr.contains(related, member)),
  );
  return { directory, unrelated } satisfies CompatWorkspace;
});

const derivedCompat = Effect.fn("derivedCompat")(function* derivedCompat(
  root: string,
  units: readonly UnitPaths[],
) {
  const files = yield* RepositoryFiles;
  const members = pipe(
    units,
    Arr.map(({ name }) => name),
    Arr.filter((name) => name !== ROOT_UNIT),
  );
  const checked = yield* Effect.filter(
    members,
    (name) => isChecked(files.join(root, name)).pipe(Effect.orElseSucceed(() => false)),
    { concurrency: 1 },
  );
  const workspaces = yield* Effect.forEach(
    checked,
    (directory) => unrelatedTo(root, members, directory),
    { concurrency: 1 },
  );
  const inCi = yield* Config.Boolean("GITHUB_ACTIONS").pipe(Config.withDefault(false));
  return { workspaces, inCi } satisfies CompatUnits;
});

const derivedConfig = Effect.fn("derivedConfig")(function* derivedConfig({
  root,
  run = {},
  ...options
}: RepositoryOptions) {
  const workspace = yield* Effect.promise(() => workspaceSettings({ root }));
  const cargo = yield* derivedCargo(root);
  const derived = yield* derivedRun(root, run);
  const units = yield* unitPathsOf(root);
  const compat = yield* derivedCompat(root, units);
  return configOf({ ...options, run: derived, workspace, cargo, units, compat });
});

export const repositoryConfig = (options: RepositoryOptions): Promise<UserConfig> =>
  Effect.runPromise(derivedConfig(options).pipe(Effect.provide(nodeRepositoryFiles)));
