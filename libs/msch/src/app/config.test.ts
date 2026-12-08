import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import { expect } from "vite-plus/test";

import { repositoryConfig } from "./config.ts";

/**
 * Time allowed for deriving a repository config, which reads workspace settings from disk.
 * @hime5 msch.test.config.timeout
 */
const TIMEOUT = 60_000;

/**
 * Checks that the remote cache URL ends with the repository's package name appended to the given
 * base.
 * @hime5 msch.test.config.remote-cache-of-repository
 */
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
}).pipe(Effect.scoped);

layer(nodeServicesLayer)("repositoryConfig", (config) => {
  config.effect(
    "names the remote cache after the package of the repository",
    () => remoteCacheOfRepository,
    TIMEOUT,
  );
});
