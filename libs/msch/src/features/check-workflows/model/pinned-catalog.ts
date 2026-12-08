import { cacheRootEffect } from "@r_masseater/node-repo/cache";
import { groupOf } from "@r_masseater/node-repo/text";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, FileSystem, Option, Path, String as Str, pipe } from "effect";

import { SELF_REPOSITORY } from "#/shared/config/index.ts";
import { MSCH_CACHE } from "#/shared/lib/cache-directory.ts";
import { TOOL_NAME } from "#/shared/lib/tool-name.ts";

import { catalogOf, targetOf } from "./served-inputs.ts";
import type { Catalog, Named } from "./served-inputs.ts";
import { ACTIONS_REF } from "./shared-actions.ts";

/** @hime5 msch.pinned-catalog.read-concurrency How many served files are read from the clone at once. */
const READ_CONCURRENCY = 8;
/** @hime5 msch.pinned-catalog.served The directory of the shared repository whose actions and workflows are served. */
const SERVED = ".github";
/** @hime5 msch.pinned-catalog.clone The cached partial clone of the shared repository. */
const CLONE = "served-actions.git";
/** @hime5 msch.pinned-catalog.remote The URL the partial clone fetches the shared repository from. */
const REMOTE = `https://github.com/${SELF_REPOSITORY}.git`;
/** @hime5 msch.pinned-catalog.tree-entry A line of git ls-tree output, split into the blob id and the path. */
const TREE_ENTRY = /^\d+ blob (?<oid>[0-9a-f]+)\t(?<name>.+)$/u;
const oidOf = groupOf("oid");
const nameOf = groupOf("name");

/** @internal */
export type PinnedServices = FileSystem.FileSystem | Path.Path | RepositoryFiles;

type Done = Effect.Effect<void>;

type GitOutput = RepositoryFiles["Service"]["gitOutput"];

interface Entry {
  readonly oid: string;
  readonly name: string;
}

const cloneOf = (root: string): Effect.Effect<string, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* prepareClone() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = yield* cacheRootEffect([TOOL_NAME, CLONE]).pipe(
      Effect.orElseSucceed(() => path.join(root, ...MSCH_CACHE, CLONE)),
    );
    yield* fs.makeDirectory(directory, { recursive: true }).pipe(Effect.ignore);
    return directory;
  });

const entryOf = (line: string): Option.Option<Entry> => {
  const match = TREE_ENTRY.exec(line);
  return Option.all({ oid: oidOf(match), name: nameOf(match) });
};

const servedEntries = (
  gitOutput: GitOutput,
  directory: string,
): Effect.Effect<Option.Option<readonly Entry[]>> =>
  gitOutput(directory, ["ls-tree", "-r", ACTIONS_REF, "--", SERVED]).pipe(
    Effect.map(
      Option.map((listing) =>
        pipe(
          Str.split(listing, "\n"),
          Arr.flatMap((line) => Option.toArray(entryOf(line))),
          Arr.filter(({ name }) => Option.isSome(targetOf(name))),
        ),
      ),
    ),
  );

const fetchCommit = (gitOutput: GitOutput, directory: string): Done =>
  Effect.gen(function* fetchPinnedCommit() {
    const present = yield* gitOutput(directory, ["cat-file", "-e", `${ACTIONS_REF}^{commit}`]);
    if (Option.isSome(present)) {
      return;
    }
    yield* gitOutput(directory, ["init", "--bare", "-q"]);
    yield* gitOutput(directory, [
      "fetch",
      "-q",
      "--no-tags",
      "--depth=1",
      "--filter=blob:none",
      REMOTE,
      ACTIONS_REF,
    ]);
  });

const missingBlobs = (
  gitOutput: GitOutput,
  directory: string,
  entries: readonly Entry[],
): Effect.Effect<readonly string[]> =>
  Effect.forEach(
    entries,
    ({ oid }) =>
      gitOutput(directory, ["cat-file", "-e", oid]).pipe(
        Effect.map((found) => pipe(found, Option.match({ onNone: () => [oid], onSome: () => [] }))),
      ),
    { concurrency: READ_CONCURRENCY },
  ).pipe(Effect.map(Arr.flatten));

const fetchBlobs = (gitOutput: GitOutput, directory: string, entries: readonly Entry[]): Done =>
  Effect.gen(function* fetchMissingBlobs() {
    const missing = yield* missingBlobs(gitOutput, directory, entries);
    if (Arr.isReadonlyArrayEmpty(missing)) {
      return;
    }
    yield* gitOutput(directory, [
      "-c",
      "fetch.negotiationAlgorithm=noop",
      "fetch",
      "-q",
      "--no-tags",
      "--no-write-fetch-head",
      "--filter=blob:none",
      REMOTE,
      ...missing,
    ]);
  });

const readEntries = (
  gitOutput: GitOutput,
  directory: string,
  entries: readonly Entry[],
): Effect.Effect<Option.Option<readonly Named[]>> =>
  Effect.forEach(
    entries,
    ({ oid, name }) =>
      gitOutput(directory, ["cat-file", "blob", oid]).pipe(
        Effect.map(Option.map((source): Named => ({ name, source }))),
      ),
    { concurrency: READ_CONCURRENCY },
  ).pipe(Effect.map(Option.all));

/** @internal */
export const pinnedCatalog = (
  root: string,
): Effect.Effect<Option.Option<Catalog>, never, PinnedServices> =>
  Effect.gen(function* readPinnedCatalog() {
    const { gitOutput } = yield* RepositoryFiles;
    const directory = yield* cloneOf(root);
    yield* fetchCommit(gitOutput, directory);
    const entries = yield* servedEntries(gitOutput, directory);
    if (Option.isNone(entries)) {
      return Option.none();
    }
    yield* fetchBlobs(gitOutput, directory, entries.value);
    const files = yield* readEntries(gitOutput, directory, entries.value);
    return pipe(files, Option.map(catalogOf));
  });
