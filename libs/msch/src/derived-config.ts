import type { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option } from "effect";

import { workspaceSettings } from "#/build-workspace-settings/index.ts";
import { unitPathsOf } from "#/run-changed/index.ts";

import { conceptUnitsOf } from "./concept-units.ts";
import { derivedCargo } from "./derived-cargo.ts";
import { derivedWorkflows } from "./derived-workflows.ts";
import { packageUnitsOf } from "./package-units.ts";
import { remoteCacheOf } from "./remote-cache.ts";
import { configOf } from "./repository-config.ts";
import type { RepositoryOptions } from "./repository-config.ts";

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

/** @internal */
export const derivedConfig = Effect.fn(function* derivedConfig({
  root,
  run = {},
  ...options
}: RepositoryOptions) {
  const [workspace, cargo, derived, units, concepts, workflows] = yield* Effect.all(
    [
      Effect.promise(() => workspaceSettings({ root })),
      derivedCargo(root),
      derivedRun(root, run),
      unitPathsOf(root),
      conceptUnitsOf(root),
      derivedWorkflows(root),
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
    ...workflows,
  });
});
