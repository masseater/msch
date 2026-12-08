import {
  RepositoryFiles,
  nodeRepositoryFiles,
  nodeServicesLayer,
} from "@r_masseater/repo-kit/repository-files";
import {
  Array as Arr,
  Console,
  Effect,
  Layer,
  Option,
  Schema,
  Stream,
  String as Str,
  pipe,
} from "effect";
import { ChildProcess } from "effect/process";

import { collectPlacedIgnoredDirectories } from "#/shared/lib/ignored-directories.ts";
import { startedOnce } from "#/shared/lib/started-once.ts";

import { cargoInputsOf } from "./cargo-inputs.ts";
import type { CargoInput, DerivedInputs } from "./cargo-inputs.ts";
import {
  CargoMetadataSchema,
  CargoSourceSchema,
  LOCK_FILE,
  MANIFEST_FILE,
  WORKSPACE_CACHE,
} from "./cargo-metadata.ts";
import type { CargoSource, CargoWorkspace } from "./cargo-metadata.ts";
import { readManifest } from "./root-manifest.ts";

/**
 * Character joining the lock file and manifest texts before hashing, so their boundary stays
 * unambiguous.
 * @hime5 msch.derive.key-separator
 */
const KEY_SEPARATOR = "\u0000";

/**
 * Exit code of a cargo metadata run that worked.
 * @hime5 msch.derive.success
 */
const SUCCESS = 0;

/**
 * Files whose contents decide whether the cached cargo metadata is still current.
 * @hime5 msch.derive.keys
 */
const KEYS = [LOCK_FILE, MANIFEST_FILE] as const;

/**
 * Arguments of cargo metadata, run offline against the locked versions.
 * @hime5 msch.derive.metadata-args
 */
const METADATA_ARGS = ["metadata", "--format-version", "1", "--offline", "--locked"];

/** Cached cargo metadata and manifest stored as JSON with the fingerprint they were read at. */
const CachedSource = Schema.fromJsonString(
  Schema.Struct({
    fingerprint: Schema.String,
    source: CargoSourceSchema,
  }),
);

/** Reads the JSON that cargo metadata prints. */
const decodeMetadata = Schema.decodeUnknownEffect(Schema.fromJsonString(CargoMetadataSchema));

/** Reads the cache file, giving nothing when it is malformed. */
const decodeCached = Schema.decodeUnknownOption(CachedSource);

/** Writes the cargo source and its fingerprint as cache JSON. */
const encodeCached = Schema.encodeEffect(CachedSource);

/** Schema constructor for the error classes of the cargo reader. */
const taggedError = Schema.TaggedError;

class MetadataFailed extends taggedError<MetadataFailed, { readonly brand: unique symbol }>()(
  "MetadataFailed",
  { output: Schema.String },
) {}

/**
 * Inputs that make a task track every file it reads, used when the cargo workspace is unknown.
 * @hime5 msch.derive.auto
 */
const AUTO: readonly CargoInput[] = [{ auto: true }];

/**
 * Node services and repository file access the derivation runs with.
 * @hime5 msch.derive.node-layer
 */
const nodeLayer = Layer.provideMerge(nodeRepositoryFiles, nodeServicesLayer);

/** Crate directory a cargo task builds and extra input globs to add. */
export interface CargoInputOptions {
  readonly directory: string;
  readonly extras?: readonly string[];
}

/** Hash of the lock file and root manifest that tells when cached metadata is stale. */
const fingerprintOf = Effect.fn("fingerprintOf")(function* fingerprintOf(root: string) {
  const files = yield* RepositoryFiles;
  const texts = yield* Effect.forEach(KEYS, (key) => files.readFile(files.join(root, key)), {
    concurrency: "unbounded",
  });
  return yield* files.hash(
    pipe(
      texts,
      Arr.map((text) => Option.getOrElse(text, () => "")),
      Arr.join(KEY_SEPARATOR),
    ),
  );
});

/** Cached cargo metadata of a workspace, when its fingerprint still matches. */
const cachedSource = Effect.fn("cachedSource")(function* cachedSource(root: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, WORKSPACE_CACHE));
  const fingerprint = yield* fingerprintOf(root);
  return text.pipe(
    Option.flatMap(decodeCached),
    Option.filter((cached) => cached.fingerprint === fingerprint),
    Option.map((cached) => cached.source),
  );
});

/** Runs cargo metadata in a workspace and decodes its output, failing with cargo's message. */
const metadataIn = Effect.fn("metadataIn")(function* metadataIn(root: string) {
  const handle = yield* ChildProcess.make("cargo", METADATA_ARGS, {
    cwd: root,
    extendEnv: true,
    stdin: "ignore",
  });
  const [output, problem] = yield* Effect.all(
    [
      handle.stdout.pipe(Stream.decodeText(), Stream.mkString),
      handle.stderr.pipe(Stream.decodeText(), Stream.mkString),
    ],
    { concurrency: "unbounded" },
  );
  const code = yield* handle.exitCode;
  if (code !== SUCCESS) {
    return yield* MetadataFailed.make({ output: Str.trim(problem) });
  }
  return yield* decodeMetadata(output);
}, Effect.scoped);

/** Reads fresh cargo metadata and manifest and saves them to the cache. */
const readSource = Effect.fn("readSource")(function* readSource(root: string) {
  const files = yield* RepositoryFiles;
  const source: CargoSource = {
    metadata: yield* metadataIn(root),
    manifest: yield* readManifest(root),
  };
  const text = yield* encodeCached({ fingerprint: yield* fingerprintOf(root), source });
  yield* files.writeFile(files.join(root, WORKSPACE_CACHE), text);
  return source;
});

/** Cargo workspace with its metadata, from the cache or cargo, and the ignored directories. */
const workspaceIn = Effect.fn("workspaceIn")(function* workspaceIn(root: string) {
  const cached = yield* cachedSource(root);
  const source = yield* Option.match(cached, {
    onNone: () => readSource(root),
    onSome: Effect.succeed,
  });
  const workspace: CargoWorkspace = {
    ...source,
    ignored: yield* collectPlacedIgnoredDirectories(root),
  };
  return workspace;
});

/**
 * Tells that a cargo workspace could not be read, so its tasks fall back to tracking every file.
 */
const warn = (root: string, reason: string): Effect.Effect<void> =>
  Console.error(
    `msch: the cargo workspace in ${root} could not be read, so its cargo tasks track every file they read: ${reason}`,
  );

/** Loads a cargo workspace, warning and giving nothing when cargo fails. */
const loaded = (
  root: string,
): Effect.Effect<Option.Option<CargoWorkspace>, never, Layer.Success<typeof nodeLayer>> =>
  workspaceIn(root).pipe(
    Effect.asSome,
    Effect.catchTag("MetadataFailed", ({ output }) => Effect.fail(output)),
    Effect.tapError((cause) => warn(root, String(cause))),
    Effect.orElseSucceed(() => Option.none<CargoWorkspace>()),
  );

/** Shares one load per workspace root among every task that asks. */
const loadedOnce = startedOnce<Option.Option<CargoWorkspace>>();

/** Loads the cargo workspace at a root once per process. */
const loadWorkspace = (root: string): Promise<Option.Option<CargoWorkspace>> =>
  loadedOnce(root, () => Effect.runPromise(loaded(root).pipe(Effect.provide(nodeLayer))));

/** Nearest directory at or above a path that holds a Cargo.lock. */
const lockDirectory = (
  directory: string,
): Effect.Effect<Option.Option<string>, never, RepositoryFiles> =>
  Effect.gen(function* findLockDirectory() {
    const files = yield* RepositoryFiles;
    if (yield* files.exists(files.join(directory, LOCK_FILE))) {
      return Option.some(directory);
    }
    const parent = files.dirname(directory);
    if (parent === directory) {
      return Option.none<string>();
    }
    return yield* lockDirectory(parent);
  });

/**
 * Writes the file listing a crate's dependency closure when it changed, and returns the task
 * inputs.
 */
const writeClosure = Effect.fn("writeClosure")(function* writeClosure(
  root: string,
  derived: DerivedInputs,
) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, derived.closureFile);
  const written = yield* files.readFile(file);
  if (!Option.exists(written, (text) => text === derived.closure)) {
    yield* files.writeFile(file, derived.closure);
  }
  return derived.inputs;
});

/**
 * Task inputs of a crate in a workspace, or every read file when the workspace cannot be loaded.
 */
const inputsIn = Effect.fn("inputsIn")(function* inputsIn(
  root: string,
  directory: string,
  extras: readonly string[],
) {
  const workspace = yield* Effect.promise(() => loadWorkspace(root));
  return yield* Option.match(workspace, {
    onNone: () => Effect.succeed(AUTO),
    onSome: (found) => writeClosure(root, cargoInputsOf({ workspace: found, directory, extras })),
  });
});

/** Finds the cargo workspace of a directory and derives the inputs of its cargo task. */
const deriveCargoInputs = Effect.fn("deriveCargoInputs")(function* deriveCargoInputs({
  directory,
  extras = [],
}: CargoInputOptions) {
  const files = yield* RepositoryFiles;
  const absolute = files.resolve(directory);
  const root = yield* lockDirectory(absolute);
  return yield* Option.match(root, {
    onNone: () => Effect.succeed(AUTO),
    onSome: (found) => inputsIn(found, absolute, extras),
  });
});

/** Gives a Vite+ cargo task the exact source files it depends on, from cargo metadata. */
export const cargoInputs = (options: CargoInputOptions): Promise<readonly CargoInput[]> =>
  Effect.runPromise(deriveCargoInputs(options).pipe(Effect.provide(nodeLayer)));
