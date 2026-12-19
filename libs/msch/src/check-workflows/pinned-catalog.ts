import { cacheRootEffect } from "@r_masseater/node-repo/cache";
import { groupOf } from "@r_masseater/node-repo/text";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  Array as Arr,
  Context,
  Effect,
  FileSystem,
  Option,
  Path,
  String as Str,
  pipe,
} from "effect";

import { MSCH_CACHE } from "#/cache-directory.ts";
import { SELF_REPOSITORY } from "#/config/index.ts";
import { TOOL_NAME } from "#/tool-name.ts";

import { catalogOf, targetOf } from "./served-inputs.ts";
import type { Catalog, Named } from "./served-inputs.ts";
import { ACTIONS_REF } from "./shared-actions.ts";

/** @hime5 msch.pinned-catalog.read-concurrency */
const READ_CONCURRENCY = 8;
/** @hime5 msch.pinned-catalog.served */
const SERVED = ".github";
/** @hime5 msch.pinned-catalog.clone */
const CLONE = "served-actions.git";
/** @hime5 msch.pinned-catalog.remote */
const REMOTE = `https://github.com/${SELF_REPOSITORY}.git`;
/** @hime5 msch.pinned-catalog.pinned-commit */
const PINNED_COMMIT = `${ACTIONS_REF}^{commit}`;
/** @hime5 msch.pinned-catalog.tree-entry */
const TREE_ENTRY = /^\d+ blob (?<oid>[0-9a-f]+)\t(?<name>.+)$/u;
const oidOf = groupOf("oid");
const nameOf = groupOf("name");

/** @hime5 msch.pinned-catalog.given-pinned-files */
export const GivenPinnedFiles = Context.Reference<Option.Option<readonly Named[]>>(
  "msch/GivenPinnedFiles",
  { defaultValue: () => Option.none() },
);

/**
 * @hime5 msch.pinned-catalog.pinned-services
 * @internal
 */
export type PinnedServices = FileSystem.FileSystem | Path.Path | RepositoryFiles;

/** @hime5 msch.pinned-catalog.done */
type Done = Effect.Effect<void>;

/** @hime5 msch.pinned-catalog.clone-git */
type CloneGit = (args: readonly string[]) => Effect.Effect<Option.Option<string>>;

/** @hime5 msch.pinned-catalog.entry */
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

const cloneGit =
  (gitOutput: RepositoryFiles["Service"]["gitOutput"], directory: string): CloneGit =>
  (args) =>
    gitOutput(directory, ["--git-dir", directory, ...args]);

const entryOf = (line: string): Option.Option<Entry> => {
  const match = TREE_ENTRY.exec(line);
  return Option.all({ oid: oidOf(match), name: nameOf(match) });
};

const servedEntries = (git: CloneGit): Effect.Effect<Option.Option<readonly Entry[]>> =>
  git(["ls-tree", "-r", ACTIONS_REF, "--", SERVED]).pipe(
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

const remoteOf = (
  gitOutput: RepositoryFiles["Service"]["gitOutput"],
  root: string,
): Effect.Effect<string> =>
  gitOutput(root, ["cat-file", "-e", PINNED_COMMIT]).pipe(
    Effect.map(Option.match({ onNone: () => REMOTE, onSome: () => root })),
  );

const fetchCommit = (git: CloneGit, remote: string): Done =>
  Effect.gen(function* fetchPinnedCommit() {
    const present = yield* git(["cat-file", "-e", PINNED_COMMIT]);
    if (Option.isSome(present)) {
      return;
    }
    yield* git(["init", "--bare", "-q"]);
    yield* git([
      "fetch",
      "-q",
      "--no-tags",
      "--depth=1",
      "--filter=blob:none",
      remote,
      ACTIONS_REF,
    ]);
  });

const missingBlobs = (git: CloneGit, entries: readonly Entry[]): Effect.Effect<readonly string[]> =>
  Effect.forEach(
    entries,
    ({ oid }) =>
      git(["cat-file", "-e", oid]).pipe(
        Effect.map((found) => pipe(found, Option.match({ onNone: () => [oid], onSome: () => [] }))),
      ),
    { concurrency: READ_CONCURRENCY },
  ).pipe(Effect.map(Arr.flatten));

const fetchBlobs = (git: CloneGit, remote: string, entries: readonly Entry[]): Done =>
  Effect.gen(function* fetchMissingBlobs() {
    const missing = yield* missingBlobs(git, entries);
    if (Arr.isReadonlyArrayEmpty(missing)) {
      return;
    }
    yield* git([
      "-c",
      "fetch.negotiationAlgorithm=noop",
      "fetch",
      "-q",
      "--no-tags",
      "--no-write-fetch-head",
      "--filter=blob:none",
      remote,
      ...missing,
    ]);
  });

const readEntries = (
  git: CloneGit,
  entries: readonly Entry[],
): Effect.Effect<Option.Option<readonly Named[]>> =>
  Effect.forEach(
    entries,
    ({ oid, name }) =>
      git(["cat-file", "blob", oid]).pipe(
        Effect.map(Option.map((source): Named => ({ name, source }))),
      ),
    { concurrency: READ_CONCURRENCY },
  ).pipe(Effect.map(Option.all));

const fetchedFiles = (
  root: string,
): Effect.Effect<Option.Option<readonly Named[]>, never, PinnedServices> =>
  Effect.gen(function* readPinnedFiles() {
    const { gitOutput } = yield* RepositoryFiles;
    const directory = yield* cloneOf(root);
    const git = cloneGit(gitOutput, directory);
    const remote = yield* remoteOf(gitOutput, root);
    yield* fetchCommit(git, remote);
    const entries = yield* servedEntries(git);
    if (Option.isNone(entries)) {
      return Option.none();
    }
    yield* fetchBlobs(git, remote, entries.value);
    return yield* readEntries(git, entries.value);
  });

/** @internal */
export const pinnedCatalog = (
  root: string,
): Effect.Effect<Option.Option<Catalog>, never, PinnedServices> =>
  Effect.gen(function* givenOrFetchedCatalog() {
    const given = yield* GivenPinnedFiles;
    const files = yield* Option.match(given, {
      onNone: () => fetchedFiles(root),
      onSome: Effect.succeedSome,
    });
    return pipe(files, Option.map(catalogOf));
  });
