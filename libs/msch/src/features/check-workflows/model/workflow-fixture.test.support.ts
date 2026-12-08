import { Array as Arr, Effect, FileSystem, Path, Record as Rec, pipe } from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

/**
 * Services that workflow fixtures need.
 * @internal
 */
export type FixtureServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

/** Writes fixture files under a directory. */
const writeFiles = (
  root: string,
  files: Readonly<Record<string, string>>,
): Effect.Effect<void, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* write() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* pipe(
      Rec.toEntries(files),
      (items) =>
        Effect.forEach(
          items,
          ([file, source]) => {
            const target = path.join(root, file);
            return fs
              .makeDirectory(path.dirname(target), { recursive: true })
              .pipe(Effect.andThen(fs.writeFileString(target, source)));
          },
          { concurrency: 1 },
        ),
      Effect.orDie,
    );
  });

/**
 * Creates a temporary git repository holding the given files.
 * @internal
 */
export const directoryWith = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* directory() {
    const fs = yield* FileSystem.FileSystem;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "msch-ci-" }).pipe(Effect.orDie);
    yield* writeFiles(root, files);
    yield* spawner
      .exitCode(ChildProcess.make("git", ["init", "-q"], { cwd: root }))
      .pipe(Effect.orDie);
    return root;
  });

/**
 * Joins rows into a text that ends with a newline.
 * @internal
 */
export const lines = (...rows: readonly string[]): string => `${Arr.join(rows, "\n")}\n`;
