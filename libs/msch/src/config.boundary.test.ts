import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { nodeRepositoryFiles } from "@r_masseater/repo-kit/node-repository-files";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Deferred, Duration, Effect, FileSystem, Layer, Path, String as Str } from "effect";
import { expect } from "vite-plus/test";

import { repositoryConfig } from "./config.ts";
import { derivedConfig } from "./derived-config.ts";

/** @hime5 msch.test.config.timeout */
const TIMEOUT = 60_000;

/** @hime5 msch.test.config.barrier-timeout-seconds */
const BARRIER_TIMEOUT_SECONDS = 5;

/** @hime5 msch.test.config.test-layer */
const testLayer = Layer.mergeAll(nodeServicesLayer, nodeRepositoryFiles);

const awaitPeer = (peer: Deferred.Deferred<boolean>): Effect.Effect<boolean> =>
  Deferred.await(peer).pipe(
    Effect.timeoutOrElse({
      duration: Duration.seconds(BARRIER_TIMEOUT_SECONDS),
      orElse: () => Effect.die(new Error("derivedConfig ran independent steps sequentially")),
    }),
  );

/** @hime5 msch.test.config.remote-cache-of-repository */
const remoteCacheOfRepository = Effect.gen(function* remoteCacheOfRepository() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "msch-config-" });
  yield* fs.writeFileString(path.join(root, "package.json"), '{ "name": "demo" }\n');
  const config = yield* Effect.promise(() =>
    repositoryConfig({ root, run: { remoteCache: "https://cache.example/projects/" } }),
  );

  expect(config).toHaveProperty(
    ["run", "cache", "remote", "url"],
    "https://cache.example/projects/demo",
  );
  expect(config).toHaveProperty(["fu4"]);
  expect(config).toHaveProperty(["run", "tasks", "y8", "cache", "output"], []);
  expect(config).toHaveProperty(["run", "tasks", "wism", "cache", "output"], []);
  expect(config).toHaveProperty(["run", "tasks", "fu4", "cache", "output"], []);
}).pipe(Effect.scoped);

/** @hime5 msch.test.config.parallel-derivation */
const derivesIndependentStepsInParallel = Effect.gen(function* derivesIndependentStepsInParallel() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const base = yield* RepositoryFiles;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "msch-config-parallel-" });
  yield* fs.writeFileString(path.join(root, "package.json"), '{ "name": "parallel-demo" }\n');
  const cargoArrived = yield* Deferred.make<boolean>();
  const manifestArrived = yield* Deferred.make<boolean>();
  const gatedFiles = RepositoryFiles.of({
    ...base,
    exists: (file) =>
      Effect.gen(function* gatedExists() {
        if (Str.endsWith("/Cargo.toml")(file)) {
          yield* Deferred.succeed(cargoArrived, true);
          yield* awaitPeer(manifestArrived);
        }
        return yield* base.exists(file);
      }),
    readFile: (file) =>
      Effect.gen(function* gatedReadFile() {
        if (Str.endsWith("/package.json")(file)) {
          yield* Deferred.succeed(manifestArrived, true);
          yield* awaitPeer(cargoArrived);
        }
        return yield* base.readFile(file);
      }),
  });
  const config = yield* derivedConfig({
    root,
    run: { remoteCache: "https://cache.example/projects/" },
  }).pipe(Effect.provideService(RepositoryFiles, gatedFiles));

  expect(config).toHaveProperty(
    ["run", "cache", "remote", "url"],
    "https://cache.example/projects/parallel-demo",
  );
}).pipe(Effect.scoped);

layer(testLayer)("repositoryConfig", (config) => {
  config.effect(
    "names the remote cache after the package of the repository",
    () => remoteCacheOfRepository,
    TIMEOUT,
  );

  config.effect(
    "runs independent derivation steps concurrently in derivedConfig",
    () => derivesIndependentStepsInParallel,
    TIMEOUT,
  );
});
