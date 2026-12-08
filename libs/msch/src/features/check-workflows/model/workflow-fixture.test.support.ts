import { nodeRepositoryFiles, nodeServicesLayer } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, FileSystem, Layer, Path, Record as Rec, pipe } from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

/** @internal */
export type FixtureServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

/** @hime5 msch.test.workflow-fixture.layer The repository files and platform services the msch ci tests run with. @internal */
export const fixtureLayer = Layer.provideMerge(nodeRepositoryFiles, nodeServicesLayer);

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

/** @internal */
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

/** @internal */
export const lines = (...rows: readonly string[]): string => `${Arr.join(rows, "\n")}\n`;
