import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";

import { CLOSURE_FILE, FINGERPRINT_FILE, LOCK_FILE } from "#/shared/lib/locked-closure-paths.ts";

import { lockedClosures } from "./locked-closures.ts";

/**
 * Separates entries in the closure and fingerprint files.
 * @hime5 msch.locked-closure-files.line
 */
const LINE = "\n";

/**
 * How many closure files are written at once.
 * @hime5 msch.locked-closure-files.file-concurrency
 */
const FILE_CONCURRENCY = 16;

/** Writes a file only when its text changes, so unchanged files keep their timestamps. */
const writeChanged = Effect.fn("writeChanged")(function* writeChanged(file: string, text: string) {
  const files = yield* RepositoryFiles;
  const written = yield* files.readFile(file);
  if (!Option.exists(written, (found) => found === text)) {
    yield* files.writeFile(file, text);
  }
});

/** Tells whether the closure files already match the current lockfile. */
const isWritten = Effect.fn("isWritten")(function* isWritten(root: string, fingerprint: string) {
  const files = yield* RepositoryFiles;
  const recorded = yield* files.readFile(files.join(root, FINGERPRINT_FILE));
  const [hash, ...importers] = recorded.pipe(
    Option.getOrElse(() => ""),
    Str.split(LINE),
  );
  if (hash !== fingerprint) {
    return false;
  }
  const present = yield* Effect.forEach(
    importers,
    (importer) => files.exists(files.join(root, importer, CLOSURE_FILE)),
    { concurrency: FILE_CONCURRENCY },
  );
  return pipe(present, Arr.every(Boolean));
});

/**
 * Writes the locked dependency closure of every workspace and records the lockfile they came from.
 */
const writeAll = Effect.fn("writeAll")(function* writeAll(root: string, fingerprint: string) {
  const files = yield* RepositoryFiles;
  const closures = yield* lockedClosures(root);
  const entries = closures.pipe(
    Option.getOrElse(() => ({})),
    Rec.toEntries,
  );
  yield* Effect.forEach(
    entries,
    ([importer, closure]) =>
      writeChanged(files.join(root, importer, CLOSURE_FILE), Arr.join(closure, LINE)),
    { concurrency: FILE_CONCURRENCY, discard: true },
  );
  const importers = pipe(
    entries,
    Arr.map(([importer]) => importer),
  );
  yield* files.writeFile(
    files.join(root, FINGERPRINT_FILE),
    Arr.join([fingerprint, ...importers], LINE),
  );
});

/**
 * Writes each workspace's locked dependency closure when the lockfile changed, so caches key on
 * what a workspace really installs.
 * @internal
 */
export const writeLockedClosures = Effect.fn("writeLockedClosures")(function* writeLockedClosures(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const fingerprint = yield* files.hashFile(files.join(root, LOCK_FILE));
  if (Option.isNone(fingerprint)) {
    return;
  }
  const written = yield* isWritten(root, fingerprint.value);
  if (!written) {
    yield* writeAll(root, fingerprint.value);
  }
});
