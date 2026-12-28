import { layer as fileSystemLayer } from "@effect/platform-node-shared/NodeFileSystem";
import { layer as pathLayer } from "@effect/platform-node-shared/NodePath";
import { callerDirectory } from "@r_masseater/msch-workspace/config-root";
import { Effect, Option } from "effect";
import type { UserConfig } from "vite-plus";

import type { MschConfig } from "#/vite.d.ts";

import { savedRun, savingRun, snapshotDirectory } from "./run-snapshot.ts";

/** @hime5 msch.define-config.repository-settings */
interface RepositorySettings extends UserConfig {
  readonly msch?: MschConfig;
}

const derived = (root: string, given: UserConfig): Effect.Effect<UserConfig> =>
  Effect.promise(() => import("./full-config.ts")).pipe(
    Effect.flatMap(({ fullConfig }) => Effect.promise(() => fullConfig(root, given))),
  );

const sharedConfig = Effect.fn(function* sharedConfig(
  root: string,
  given: UserConfig,
  directory: string,
) {
  const saved = yield* savedRun(directory, root);
  if (Option.isSome(saved)) {
    const config: UserConfig = { run: saved.value };
    return config;
  }
  const config = yield* derived(root, given);
  yield* Option.match(Option.fromNullishOr(config.run), {
    onNone: () => Effect.void,
    onSome: (run) => savingRun(directory, root, run),
  });
  return config;
});

const configFor = Effect.fn(function* configFor(root: string, given: UserConfig) {
  const directory = yield* snapshotDirectory();
  if (Option.isSome(directory)) {
    return yield* sharedConfig(root, given, directory.value);
  }
  return yield* derived(root, given);
});

/** @internal */
export const configIn = (root: string, given: UserConfig = {}): Promise<UserConfig> =>
  Effect.runPromise(configFor(root, given).pipe(Effect.provide([fileSystemLayer, pathLayer])));

export const defineConfig = (given: RepositorySettings = {}): Promise<UserConfig> =>
  configIn(callerDirectory([import.meta.filename]), given);
export { snapshotEnv } from "./run-snapshot.ts";
