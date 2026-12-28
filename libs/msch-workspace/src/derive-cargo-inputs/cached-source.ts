import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";

import { CONFIG_FILE } from "./cargo-config.ts";
import {
  CargoSourceSchema,
  LOCK_FILE,
  MANIFEST_FILE,
  WORKSPACE_CACHE,
  isLocal,
} from "./cargo-metadata.ts";
import type { CargoSource } from "./cargo-metadata.ts";
import { metadataIn } from "./read-metadata.ts";
import { readManifest } from "./root-manifest.ts";

export { PNPM_WORKSPACE_FILE } from "@r_masseater/glossary";

/** @hime5 msch.cached-source.key-separator */
const KEY_SEPARATOR = "\u0000";

/** @hime5 msch.cached-source.workspace-files */
const WORKSPACE_FILES: readonly string[] = [LOCK_FILE, MANIFEST_FILE, CONFIG_FILE];

/** @hime5 msch.cached-source.manifests */
const MANIFESTS = `:(glob)**/${MANIFEST_FILE}`;

/** @hime5 msch.cached-source.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch-workspace.cargo-inputs.cached-source */
const CachedSource = Schema.fromJsonString(
  Schema.Struct({
    fingerprint: Schema.String,
    source: CargoSourceSchema,
  }),
);

const decodeCached = Schema.decodeUnknownOption(CachedSource);

const encodeCached = Schema.encodeEffect(CachedSource);

const localManifests = ({ metadata }: CargoSource): readonly string[] =>
  pipe(
    metadata.packages,
    Arr.filter(isLocal),
    Arr.map((entry) => entry.manifest_path),
  );

const fingerprintOf = Effect.fn(function* fingerprintOf(root: string, named: readonly string[]) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.matchingFiles(root, [MANIFESTS]);
  const keys = pipe(
    [...WORKSPACE_FILES, ...listed, ...named],
    Arr.map((file) => files.resolve(root, file)),
    Arr.dedupe,
  );
  const states = yield* Effect.forEach(
    Arr.sort(keys, Str.Order),
    (file) =>
      files
        .readFile(file)
        .pipe(Effect.map((text) => [file, Option.getOrElse(text, () => "")] as const)),
    { concurrency: READ_CONCURRENCY },
  );
  return yield* files.hash(pipe(states, Arr.flatten, Arr.join(KEY_SEPARATOR)));
});

const cachedSource = Effect.fn(function* cachedSource(root: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, WORKSPACE_CACHE));
  const cached = text.pipe(Option.flatMap(decodeCached));
  const named = pipe(
    Option.toArray(cached),
    Arr.flatMap(({ source }) => localManifests(source)),
  );
  const fingerprint = yield* fingerprintOf(root, named);
  return cached.pipe(
    Option.filter((found) => found.fingerprint === fingerprint),
    Option.map(({ source }) => source),
  );
});

const readSource = Effect.fn(function* readSource(root: string) {
  const files = yield* RepositoryFiles;
  const before = yield* fingerprintOf(root, []);
  const source: CargoSource = {
    metadata: yield* metadataIn(root),
    manifest: yield* readManifest(root),
  };
  const fingerprint = yield* fingerprintOf(root, localManifests(source));
  const after = yield* fingerprintOf(root, []);
  if (before === after) {
    const text = yield* encodeCached({ fingerprint, source });
    yield* files.writeFile(files.join(root, WORKSPACE_CACHE), text);
  }
  return source;
});

/** @internal */
export const sourceIn = Effect.fn(function* sourceIn(root: string) {
  const cached = yield* cachedSource(root);
  return yield* Option.match(cached, {
    onNone: () => readSource(root),
    onSome: Effect.succeed,
  });
});
