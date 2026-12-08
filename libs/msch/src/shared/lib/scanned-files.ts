import type { Problem } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

/** @hime5 msch.scanned-files.scanned-file Recognizes files whose text holds code or settings worth scanning, by extension or by well-known name. */
const SCANNED_FILE =
  /(?:\.(?:[cm]?[jt]sx?|jsonc?|toml|ya?ml|sh|bash|zsh|fish|rs|cs|go|mk)|(?:^|\/)(?:(?:Dockerfile|Containerfile)[^/]*|Makefile|justfile|\.tool-versions|[^./][^./]*))$/u;

/** @hime5 msch.scanned-files.lockfile Recognizes lockfiles, which are generated and never scanned. */
const LOCKFILE = /(?:^|\/)(?:[^/]*\.lock|[^/]*-lock\.(?:json|ya?ml))$/u;

/** @hime5 msch.scanned-files.tool-versions Recognizes files that pin tool versions for mise. */
const TOOL_VERSIONS = /(?:^|\/)(?:\.?mise(?:\.[^/]+)?\.toml|\.tool-versions)$/u;

/** @hime5 msch.scanned-files.read-concurrency How many files are read at once during a scan. */
const READ_CONCURRENCY = 64;

export interface Listed {
  readonly name: string;
  readonly file: string;
}

export const isScannedText = ({ name }: Listed): boolean =>
  SCANNED_FILE.test(name) && !LOCKFILE.test(name);

export const isToolVersions = ({ name }: Listed): boolean => TOOL_VERSIONS.test(name);

/** @internal */
export const listedFiles = Effect.fn("listedFiles")(function* listedFiles(root: string) {
  const files = yield* RepositoryFiles;
  const names = yield* files.ownedFiles(root);
  return pipe(
    names,
    Arr.map((name): Listed => ({ name, file: files.join(root, name) })),
  );
});

/** @internal */
export const presentFiles = Effect.fn("presentFiles")(function* presentFiles(
  listed: readonly Listed[],
) {
  const files = yield* RepositoryFiles;
  return yield* pipe(
    listed,
    Effect.filter(({ file }) => files.exists(file)),
  );
});

/** @internal */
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

export interface ReadFile extends Listed {
  readonly source: string;
}

/** @internal */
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
