import { TOOL_NAME } from "@r_masseater/msch-vocabulary";
import { mschCache } from "@r_masseater/msch-workspace/cache-directory";
import { localDirectory } from "@r_masseater/node-repo/local-state";
import { groupOf } from "@r_masseater/quinvaro";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Console, Context, Effect, Option, Path, String as Str, pipe } from "effect";
import type { FileSystem } from "effect";

import { catalogOf, targetOf } from "./served-inputs.ts";
import type { Catalog, Named } from "./served-inputs.ts";
import { ACTIONS_REF, ACTIONS_REPOSITORY } from "./shared-actions.ts";

/** @hime5 msch.pinned-catalog.read-concurrency */
const READ_CONCURRENCY = 8;
/** @hime5 msch.pinned-catalog.served */
const SERVED = ".github";
/** @hime5 msch.pinned-catalog.clone */
const CLONE = "served-actions.git";
/** @hime5 msch.pinned-catalog.remote */
const REMOTE = `https://github.com/${ACTIONS_REPOSITORY}.git`;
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

const cloneOf = Effect.fn(function* cloneOf(root: string) {
  const path = yield* Path.Path;
  return yield* localDirectory({ owner: TOOL_NAME, name: CLONE }).pipe(
    Effect.tapError(({ message }) =>
      Effect.logDebug(`the shared actions are cloned into the repository's own cache: ${message}`),
    ),
    Effect.catch(() => localDirectory({ in: path.join(root, ...mschCache()), name: CLONE })),
    Effect.tapError(({ message }) =>
      Console.error(
        `msch: no directory can hold the shared actions, so the inputs given to them are not checked: ${message}`,
      ),
    ),
    Effect.option,
  );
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

const servedFiles = Effect.fn(function* servedFiles(git: CloneGit, remote: string) {
  yield* fetchCommit(git, remote);
  const entries = yield* servedEntries(git);
  if (Option.isNone(entries)) {
    return Option.none<readonly Named[]>();
  }
  yield* fetchBlobs(git, remote, entries.value);
  return yield* readEntries(git, entries.value);
});

const fetchedFiles = (
  root: string,
): Effect.Effect<Option.Option<readonly Named[]>, never, PinnedServices> =>
  Effect.gen(function* readPinnedFiles() {
    const { gitOutput } = yield* RepositoryFiles;
    const directory = yield* cloneOf(root);
    if (Option.isNone(directory)) {
      return Option.none();
    }
    const remote = yield* remoteOf(gitOutput, root);
    return yield* servedFiles(cloneGit(gitOutput, directory.value), remote);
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
