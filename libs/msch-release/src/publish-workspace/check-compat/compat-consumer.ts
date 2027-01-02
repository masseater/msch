import { readWorkspaceManifestKeys } from "@pnpm/workspace.workspace-manifest-reader";
import { NODE_MODULES_DIRECTORY } from "@r_masseater/glossary";
import { run } from "@r_masseater/node-repo/process";
import { installedPackageJson } from "@r_masseater/pnpm-files/node";
import {
  readRawPackageJson,
  readVersionedPackageJson,
  updatePackageJson,
  writePackageJson,
} from "@r_masseater/pnpm-files/npm";
import { updateWorkspaceManifest } from "@r_masseater/pnpm-files/pnpm";
import { toolFailed } from "@r_masseater/vpa";
import { Effect, FileSystem, Option, Path, Record as Rec, Schema } from "effect";

import { consumerOf, VITE_PLUS, viteOfVitePlus } from "./compat-manifest.ts";
import type { Consumer, ConsumerSpec } from "./compat-manifest.ts";

/** @hime5 msch.compat-consumer.source-settings */
const SOURCE_SETTINGS: ReadonlySet<string> = new Set([
  "fetchRetries",
  "fetchRetryFactor",
  "fetchRetryMaxtimeout",
  "fetchRetryMintimeout",
  "fetchTimeout",
  "minimumReleaseAge",
  "minimumReleaseAgeExclude",
  "minimumReleaseAgeIgnoreMissingTime",
  "minimumReleaseAgeStrict",
  "namedRegistries",
  "networkConcurrency",
  "nodeDownloadMirrors",
  "registries",
  "registry",
  "trustPolicy",
  "trustPolicyExclude",
  "trustPolicyIgnoreAfter",
]);

/** @hime5 msch.compat-consumer.install-args */
const INSTALL_ARGS = ["install", "--ignore-scripts", "--no-frozen-lockfile"];

/** @hime5 msch.compat-consumer.pinned */
const Pinned = Schema.optionalKey(Schema.Json);

/** @hime5 msch.compat-consumer.dev-engines */
const DevEngines = Schema.Struct({ packageManager: Pinned });

/** @hime5 msch.compat-consumer.manifest-package-manager */
const ManifestPackageManager = Schema.Struct({
  packageManager: Pinned,
  devEngines: Schema.optionalKey(DevEngines),
});

/** @internal */
export const installedIn = (path: Path.Path, consumer: string, name: string): string =>
  path.join(consumer, NODE_MODULES_DIRECTORY, name);

const packageManagerOf = Effect.fn(function* packageManagerOf(root: string) {
  const manifest = yield* readRawPackageJson(root);
  return yield* Schema.decodeEffect(ManifestPackageManager)(manifest);
});

const settingsOf = Effect.fn(function* settingsOf(root: string) {
  const sources = yield* Effect.tryPromise({
    try: () => readWorkspaceManifestKeys(root, SOURCE_SETTINGS),
    catch: toolFailed("pnpm"),
  });
  return { ...sources, nodeLinker: "hoisted" };
});

const install = Effect.fn(function* install(
  directory: string,
  { dependencies, overrides }: Consumer,
) {
  yield* updatePackageJson(directory, (current) => ({
    dependencies: { ...current.dependencies, ...dependencies },
  }));
  yield* updateWorkspaceManifest(directory, (current) => ({
    overrides: { ...current.overrides, ...overrides },
  }));
  yield* run("vp", INSTALL_ARGS, { cwd: directory, show: true });
});

const installViteOfVitePlus = Effect.fn(function* installViteOfVitePlus(directory: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const manifest = yield* Effect.fromOption(installedPackageJson(VITE_PLUS, directory)).pipe(
    Effect.orDie,
  );
  const text = yield* fileSystem.readFileString(manifest);
  yield* Option.match(viteOfVitePlus(text), {
    onNone: () => Effect.void,
    onSome: (vite) => install(directory, { dependencies: { vite }, overrides: { vite } }),
  });
});

/**
 * @hime5 msch.compat-consumer.installed
 * @internal
 */
export interface InstalledConsumer {
  readonly directory: string;
  readonly runtime: string;
  readonly version: string;
}

const runtimeIn = Effect.fn(function* runtimeIn(directory: string) {
  const path = yield* Path.Path;
  const node = path.join(directory, NODE_MODULES_DIRECTORY, "node");
  const { version } = yield* readVersionedPackageJson(node);
  return {
    directory,
    runtime: path.join(node, "bin", "node"),
    version,
  } satisfies InstalledConsumer;
});

const projectLike = Effect.fn(function* projectLike(root: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const directory = yield* fileSystem.makeTempDirectoryScoped();
  const packageManager = yield* packageManagerOf(root);
  const settings = yield* settingsOf(root);
  yield* writePackageJson(directory, { ...packageManager, private: true, type: "module" });
  yield* updateWorkspaceManifest(directory, settings);
  return directory;
});

/** @internal */
export const installedConsumer = Effect.fn(function* installedConsumer(
  root: string,
  spec: ConsumerSpec,
) {
  const directory = yield* projectLike(root);
  yield* install(directory, consumerOf(spec));
  if (Rec.has(spec.peers, VITE_PLUS)) {
    yield* installViteOfVitePlus(directory);
  }
  return yield* runtimeIn(directory);
});
