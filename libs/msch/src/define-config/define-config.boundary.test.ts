import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { INSTALLED_LOCK_FILE } from "@r_masseater/msch-vocabulary";
import { nodeRepositoryFiles } from "@r_masseater/repo-kit/node-repository-files";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { definePreset } from "@r_masseater/vpa-presets";
import {
  Deferred,
  Duration,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Record as Rec,
  String as Str,
} from "effect";
import { expect } from "vite-plus/test";

import { derivedConfig } from "#/repository-config/index.ts";

import { configIn } from "./define-config.ts";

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

/** @hime5 msch.test.config.origin-url */
const ORIGIN_URL = "https://github.com/acme/demo.git";

/** @hime5 msch.test.config.cloned-repository */
const clonedRepository = Effect.gen(function* clonedRepository() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const files = yield* RepositoryFiles;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "msch-config-" });
  yield* fs.writeFileString(path.join(root, "package.json"), '{ "name": "demo-repository" }\n');
  yield* files.gitOutput(root, ["init"]);
  yield* files.gitOutput(root, ["remote", "add", "origin", ORIGIN_URL]);
  return root;
});

const remoteCacheOfRepository = Effect.fn(function* remoteCacheOfRepository(given: string) {
  const root = yield* clonedRepository;
  const config = yield* configIn(root, { run: { cache: { remote: { url: given } } } });

  expect(config).toHaveProperty(
    ["run", "cache", "remote", "url"],
    "https://cache.example/projects/demo",
  );
  expect(config).toHaveProperty(["fu4"]);
  expect(config).toHaveProperty(["run", "tasks", "y8", "cache", "output"], []);
  expect(config).toHaveProperty(["run", "tasks", "wism", "cache", "output"], []);
  expect(config).toHaveProperty(["run", "tasks", "fu4"], { command: [] });
}, Effect.scoped);

/** @hime5 msch.test.config.parallel-derivation */
const derivesIndependentStepsInParallel = Effect.gen(function* derivesIndependentStepsInParallel() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const base = yield* RepositoryFiles;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "msch-config-parallel-" });
  yield* fs.writeFileString(path.join(root, "package.json"), '{ "name": "parallel-demo" }\n');
  const cargoArrived = yield* Deferred.make<boolean>();
  const originArrived = yield* Deferred.make<boolean>();
  const gatedFiles = RepositoryFiles.of({
    ...base,
    exists: Effect.fn(function* exists(file) {
      if (Str.endsWith("/Cargo.toml")(file)) {
        yield* Deferred.succeed(cargoArrived, true);
        yield* awaitPeer(originArrived);
      }
      return yield* base.exists(file);
    }),
    originUrl: Effect.fn(function* originUrl() {
      yield* Deferred.succeed(originArrived, true);
      yield* awaitPeer(cargoArrived);
      return Option.some("https://github.com/acme/parallel-demo");
    }),
  });
  const config = yield* derivedConfig(root, {
    run: { cache: { remote: { url: "https://cache.example/projects/" } } },
  }).pipe(Effect.provideService(RepositoryFiles, gatedFiles));

  expect(config).toHaveProperty(
    ["run", "cache", "remote", "url"],
    "https://cache.example/projects/parallel-demo",
  );
}).pipe(Effect.scoped);

/** @hime5 msch.test.config.installed-workspace */
const INSTALLED_WORKSPACE = {
  "pnpm-workspace.yaml": 'packages:\n  - "libs/*"\n',
  "libs/kit/package.json": '{ "name": "@demo/kit", "version": "1.0.0" }\n',
  [INSTALLED_LOCK_FILE]: 'lockfileVersion: "9.0"\n',
};

/** @hime5 msch.test.config.format-command */
const FORMAT = "vp fmt --check --no-error-on-unmatched-pattern";

/** @hime5 msch.test.config.keys-tasks-without-plugins */
const keysTasksWithoutPlugins = Effect.gen(function* keysTasksWithoutPlugins() {
  const files = yield* RepositoryFiles;
  const root = yield* clonedRepository;
  yield* Effect.forEach(
    Rec.toEntries(INSTALLED_WORKSPACE),
    ([file, text]) => files.writeFile(files.join(root, file), text),
    { concurrency: 1, discard: true },
  );
  const shared = yield* configIn(root);
  const parts = { lint: { jsPlugins: ["./rules.ts"] } };
  const rules = definePreset({ reason: "this repository has its own rules", parts });
  const plugged = yield* configIn(root, { presets: { "local/rules": rules } });
  const command = ["run", "tasks", "fmt", "command"];

  expect(shared).toHaveProperty(command, expect.stringContaining("MSCH_WORKSPACE_MANIFESTS="));
  expect(plugged).toHaveProperty(command, FORMAT);
}).pipe(Effect.scoped);

layer(testLayer)("defineConfig", (config) => {
  config.effect.each([
    "https://cache.example/projects/",
    "https://cache.example/projects/demo",
    "https://cache.example/projects/demo/",
  ])(
    "ends the remote cache URL %s with the name of the GitHub repository once",
    remoteCacheOfRepository,
    TIMEOUT,
  );

  config.effect(
    "runs independent derivation steps concurrently in derivedConfig",
    () => derivesIndependentStepsInParallel,
    TIMEOUT,
  );

  config.effect(
    "keys the formatting check on the workspaces' package.json files without their versions, unless the repository brings lint plugins, which may read a version",
    () => keysTasksWithoutPlugins,
    TIMEOUT,
  );
});
