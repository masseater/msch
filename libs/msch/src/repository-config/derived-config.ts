import { workspaceSettings } from "@r_masseater/msch-checks/build-workspace-settings";
import type { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option, Predicate, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import { packageUnitsOf } from "#/package-units/index.ts";
import { remoteCacheOf } from "#/remote-cache/index.ts";
import { unitPathsOf } from "#/run-changed/index.ts";

import { derivedCargo } from "./derived-cargo.ts";
import { derivedWorkflows } from "./derived-workflows.ts";
import { configOf } from "./repository-config.ts";

type Cache = NonNullable<NonNullable<UserConfig["run"]>["cache"]>;

type CacheSettings = Exclude<Cache, boolean>;

const cacheIn = ({ run }: UserConfig): Option.Option<CacheSettings> =>
  pipe(
    Option.fromUndefinedOr(run),
    Option.flatMap(({ cache }) => Option.fromUndefinedOr(cache)),
    Option.filter((cache): cache is CacheSettings => Predicate.isObject(cache)),
  );

const withRemoteCache = (
  root: string,
  given: UserConfig,
): Effect.Effect<UserConfig, never, RepositoryFiles> => {
  const cache = Option.getOrElse(cacheIn(given), (): CacheSettings => ({}));
  const { remote = {} } = cache;
  return Option.match(Option.fromUndefinedOr(remote.url), {
    onNone: () => Effect.succeed(given),
    onSome: (written) =>
      remoteCacheOf(root, written).pipe(
        Effect.map((url) => ({
          ...given,
          run: { ...given.run, cache: { ...cache, remote: { ...remote, url } } },
        })),
      ),
  });
};

/** @internal */
export const derivedConfig = Effect.fn(function* derivedConfig(root: string, given: UserConfig) {
  const [workspace, cargo, prepared, units, workflows] = yield* Effect.all(
    [
      Effect.promise(() => workspaceSettings({ root })),
      derivedCargo(root),
      withRemoteCache(root, given),
      unitPathsOf(root),
      derivedWorkflows(root),
    ],
    { concurrency: "unbounded" },
  );
  const { compat, treeShaking } = yield* packageUnitsOf(root, units);
  return configOf({ given: prepared, workspace, cargo, units, compat, treeShaking, ...workflows });
});
