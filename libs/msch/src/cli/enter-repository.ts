import { PNPM_WORKSPACE_FILE } from "@r_masseater/glossary";
import { Array as Arr, Effect, FileSystem, Option, Path } from "effect";

const upwardFrom = (path: Path.Path, directory: string): readonly string[] => {
  const above = path.dirname(directory);
  if (above === directory) {
    return [directory];
  }
  return [directory, ...upwardFrom(path, above)];
};

/**
 * @internal
 * @hime5 msch.cli.enter-repository.enter-repository
 */
export const enterRepository = Effect.gen(function* enterRepository() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directories = upwardFrom(path, path.resolve("."));
  const held = yield* Effect.filter(
    directories,
    (directory) => fs.exists(path.join(directory, PNPM_WORKSPACE_FILE)),
    { concurrency: 1 },
  );
  yield* Option.match(Arr.head(held), {
    onNone: () => Effect.void,
    onSome: (root) =>
      Effect.sync(() => {
        process.chdir(root);
      }),
  });
});
