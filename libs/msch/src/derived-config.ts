import { listConfigFiles } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { workspaceSettings } from "#/build-workspace-settings/index.ts";
import { recordScriptFrom } from "#/concept-facts.ts";
import { cargoInputs } from "#/derive-cargo-inputs/index.ts";
import { unitPathsOf } from "#/run-changed/index.ts";

import { packageUnitsOf } from "./package-units.ts";
import { configOf } from "./repository-config.ts";
import type { RepositoryOptions } from "./repository-config.ts";
import { repositoryOrigin } from "./repository-origin.ts";
import type { Origin } from "./repository-origin.ts";
import type { CargoInputs } from "./repository-tasks.ts";

/** @hime5 msch.derived-config.cargo-manifest */
const CARGO_MANIFEST = "Cargo.toml";

const derivedCargo = Effect.fn(function* derivedCargo(root: string) {
  const files = yield* RepositoryFiles;
  const present = yield* files.exists(files.join(root, CARGO_MANIFEST));
  if (!present) {
    return Option.none<CargoInputs>();
  }
  const inputs = yield* Effect.promise(() => cargoInputs({ directory: root }));
  return Option.some(inputs);
});

/** @hime5 msch.derived-config.start */
const START = 0;

/** @hime5 msch.derived-config.slash */
const SLASH = "/";

const withoutTrailingSlashes = (url: string): string => {
  let trimmed = url;
  while (Str.endsWith(SLASH)(trimmed)) {
    trimmed = Str.slice(START, -SLASH.length)(trimmed);
  }
  return trimmed;
};

const cacheUrlFor =
  (url: string) =>
  ({ name }: Origin): string => {
    const namespace = `${SLASH}${encodeURIComponent(name)}`;
    if (Str.endsWith(namespace)(url)) {
      return url;
    }
    return `${url}${namespace}`;
  };

const remoteCacheOf = Effect.fn(function* remoteCacheOf(root: string, given: string) {
  const url = withoutTrailingSlashes(given);
  const origin = yield* repositoryOrigin(root);
  return pipe(
    origin,
    Option.map(cacheUrlFor(url)),
    Option.getOrElse(() => url),
  );
});

type RunOptions = NonNullable<RepositoryOptions["run"]>;

const derivedRun = (
  root: string,
  run: RunOptions,
): Effect.Effect<RunOptions, never, RepositoryFiles> =>
  Option.fromNullishOr(run.remoteCache).pipe(
    Option.match({
      onNone: () => Effect.succeed(run),
      onSome: (given) =>
        remoteCacheOf(root, given).pipe(Effect.map((remoteCache) => ({ ...run, remoteCache }))),
    }),
  );

const conceptUnitsOf = Effect.fn(function* conceptUnitsOf(root: string) {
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
export const derivedConfig = Effect.fn(function* derivedConfig({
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
