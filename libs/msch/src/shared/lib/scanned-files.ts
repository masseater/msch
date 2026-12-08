import type { Problem } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

/**
 * Recognizes files whose text holds code or settings worth scanning, by extension or by well-known
 * name.
 * @hime5 msch.scanned-files.scanned-file
 */
const SCANNED_FILE =
  /(?:\.(?:[cm]?[jt]sx?|jsonc?|toml|ya?ml|sh|bash|zsh|fish|rs|cs|go|mk)|(?:^|\/)(?:(?:Dockerfile|Containerfile)[^/]*|Makefile|justfile|\.tool-versions|[^./][^./]*))$/u;

/**
 * Recognizes lockfiles, which are generated and never scanned.
 * @hime5 msch.scanned-files.lockfile
 */
const LOCKFILE = /(?:^|\/)(?:[^/]*\.lock|[^/]*-lock\.(?:json|ya?ml))$/u;

/**
 * Recognizes files that pin tool versions for mise.
 * @hime5 msch.scanned-files.tool-versions
 */
const TOOL_VERSIONS = /(?:^|\/)(?:\.?mise(?:\.[^/]+)?\.toml|\.tool-versions)$/u;

/**
 * How many files are read at once during a scan.
 * @hime5 msch.scanned-files.read-concurrency
 */
const READ_CONCURRENCY = 64;

/** A tracked file, by its path in the repository and its full path. */
export interface Listed {
  readonly name: string;
  readonly file: string;
}

/** Tells whether a tracked file is source or settings rather than a lockfile. */
export const isScannedText = ({ name }: Listed): boolean =>
  SCANNED_FILE.test(name) && !LOCKFILE.test(name);

/** Tells whether a tracked file pins tool versions. */
export const isToolVersions = ({ name }: Listed): boolean => TOOL_VERSIONS.test(name);

/**
 * Lists the files the repository owns, with their full paths.
 * @internal
 */
export const listedFiles = Effect.fn("listedFiles")(function* listedFiles(root: string) {
  const files = yield* RepositoryFiles;
  const names = yield* files.ownedFiles(root);
  return pipe(
    names,
    Arr.map((name): Listed => ({ name, file: files.join(root, name) })),
  );
});

/**
 * Keeps the listed files that still exist on disk.
 * @internal
 */
export const presentFiles = Effect.fn("presentFiles")(function* presentFiles(
  listed: readonly Listed[],
) {
  const files = yield* RepositoryFiles;
  return yield* pipe(
    listed,
    Effect.filter(({ file }) => files.exists(file)),
  );
});

/**
 * Reads each listed file and collects what a scanner finds in it.
 * @internal
 */
export const scanText = Effect.fn("scanText")(function* scanText<Found>(
  listed: readonly Listed[],
  foundIn: (entry: Listed, source: string) => readonly Found[],
) {
  const files = yield* RepositoryFiles;
  const found = yield* Effect.forEach(
    listed,
    (entry) =>
      files.readFile(entry.file).pipe(
        Effect.map(
          Option.match({
            onNone: (): readonly Found[] => [],
            onSome: (source) => foundIn(entry, source),
          }),
        ),
      ),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.flatten(found);
});

/** A tracked file together with its text. */
export interface ReadFile extends Listed {
  readonly source: string;
}

/**
 * Reads the named files and collects the findings a check reports for each.
 * @internal
 */
export const problemsInFiles = Effect.fn("problemsInFiles")(function* problemsInFiles(
  root: string,
  names: readonly string[],
  problemsIn: (read: ReadFile) => readonly Problem[],
) {
  const files = yield* RepositoryFiles;
  const found = yield* Effect.forEach(
    names,
    (name) => {
      const file = files.join(root, name);
      return files.readFile(file).pipe(
        Effect.map(
          Option.match({
            onNone: (): readonly Problem[] => [],
            onSome: (source) => problemsIn({ file, name, source }),
          }),
        ),
      );
    },
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.flatten(found);
});
