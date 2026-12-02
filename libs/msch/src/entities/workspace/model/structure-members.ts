import { Array as Arr, Effect, pipe } from "effect";

import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

const ROOT_WORKSPACE = ".";
const PLUGIN_MANIFEST = ".claude-plugin/plugin.json";
const READ_CONCURRENCY = 16;

const isPlugin = Effect.fn("isPlugin")(function* isPlugin(root: string, directory: string) {
  const files = yield* RepositoryFiles;
  return yield* files.exists(files.join(root, directory, PLUGIN_MANIFEST));
});

export const structureMembers = Effect.fn("structureMembers")(function* structureMembers(
  root: string,
  directories: readonly string[],
) {
  const plugins = yield* Effect.forEach(directories, (directory) => isPlugin(root, directory), {
    concurrency: READ_CONCURRENCY,
  });
  return pipe(
    Arr.zip(directories, plugins),
    Arr.filter(([directory, plugin]) => directory !== ROOT_WORKSPACE && !plugin),
    Arr.map(([directory]) => directory),
  );
});
