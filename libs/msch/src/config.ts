import { layer as fileSystemLayer } from "@effect/platform-node/NodeFileSystem";
import { layer as pathLayer } from "@effect/platform-node/NodePath";
import { Effect, Option } from "effect";
import type { UserConfig } from "vite-plus";

import type { RepositoryOptions } from "./repository-config.ts";
import { savedRun, savingRun, snapshotDirectory } from "./run-snapshot.ts";

export type { AddedOverride, RepositoryOptions } from "./repository-config.ts";

const derived = (options: RepositoryOptions): Effect.Effect<UserConfig> =>
  Effect.promise(() => import("./full-config.ts")).pipe(
    Effect.flatMap(({ fullConfig }) => Effect.promise(() => fullConfig(options))),
  );

const sharedConfig = Effect.fn(function* sharedConfig(
  options: RepositoryOptions,
  directory: string,
) {
  const saved = yield* savedRun(directory, options.root);
  if (Option.isSome(saved)) {
    const config: UserConfig = { run: saved.value };
    return config;
  }
  const config = yield* derived(options);
  yield* Option.match(Option.fromNullishOr(config.run), {
    onNone: () => Effect.void,
    onSome: (run) => savingRun(directory, options.root, run),
  });
  return config;
});

const configFor = Effect.fn(function* configFor(options: RepositoryOptions) {
  const directory = yield* snapshotDirectory();
  if (Option.isSome(directory)) {
    return yield* sharedConfig(options, directory.value);
  }
  return yield* derived(options);
});

export const repositoryConfig = (options: RepositoryOptions): Promise<UserConfig> =>
  Effect.runPromise(configFor(options).pipe(Effect.provide([fileSystemLayer, pathLayer])));
