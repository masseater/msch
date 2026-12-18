import { listConfigFiles } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";

import { workspaceSettings } from "#/build-workspace-settings/index.ts";
import { recordScriptFrom } from "#/concept-facts.ts";
import { cargoInputs } from "#/derive-cargo-inputs/index.ts";
import { unitPathsOf } from "#/run-changed/index.ts";

import { packageUnitsOf } from "./package-units.ts";
import { configOf } from "./repository-config.ts";
import type { RepositoryOptions } from "./repository-config.ts";
import type { CargoInputs } from "./repository-tasks.ts";

/** @hime5 msch.derived-config.cargo-manifest */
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

/** @hime5 msch.derived-config.manifest */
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

/** @hime5 msch.derived-config.start */
const START = 0;

/** @hime5 msch.derived-config.slash */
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

const conceptUnitsOf = Effect.fn("conceptUnitsOf")(function* conceptUnitsOf(root: string) {
  const files = yield* RepositoryFiles;
  const configs = yield* listConfigFiles(root);
  return {
    script: recordScriptFrom(root),
    configs: pipe(
      configs,
      Arr.map((config) => files.relative(root, config)),
    ),
  };
});

/** @internal */
export const derivedConfig = Effect.fn("derivedConfig")(function* derivedConfig({
  root,
  run = {},
  ...options
}: RepositoryOptions) {
  const [workspace, cargo, derived, units, concepts] = yield* Effect.all(
    [
      Effect.promise(() => workspaceSettings({ root })),
      derivedCargo(root),
      derivedRun(root, run),
      unitPathsOf(root),
      conceptUnitsOf(root),
    ],
    { concurrency: "unbounded" },
  );
  const { compat, treeShaking } = yield* packageUnitsOf(root, units);
  return configOf({
    ...options,
    run: derived,
    workspace,
    cargo,
    units,
    concepts,
    compat,
    treeShaking,
  });
});
