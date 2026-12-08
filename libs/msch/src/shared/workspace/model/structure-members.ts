import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";

import { workspaceProjects } from "./workspace-projects.ts";

/** @hime5 msch.structure-members.root-workspace */
const ROOT_WORKSPACE = ".";

/** @hime5 msch.structure-members.plugin-manifest */
const PLUGIN_MANIFEST = ".claude-plugin/plugin.json";

/** @hime5 msch.structure-members.read-concurrency */
const READ_CONCURRENCY = 16;

const isPlugin = Effect.fn("isPlugin")(function* isPlugin(root: string, directory: string) {
  const files = yield* RepositoryFiles;
  return yield* files.exists(files.join(root, directory, PLUGIN_MANIFEST));
});

export const pluginWorkspaces = Effect.fn("pluginWorkspaces")(function* pluginWorkspaces(
  root: string,
  directories: readonly string[],
) {
  return yield* Effect.filter(directories, (directory) => isPlugin(root, directory), {
    concurrency: READ_CONCURRENCY,
  });
});

export const sourcePlugins = Effect.fn("sourcePlugins")(function* sourcePlugins(
  root: string,
  directories: readonly string[],
) {
  const plugins = yield* pluginWorkspaces(root, directories);
  const projects = yield* workspaceProjects(root);
  const published = pipe(
    projects,
    Arr.filter((project) => project.published),
    Arr.map(({ directory }) => directory),
  );
  return pipe(
    plugins,
    Arr.filter((directory) => !Arr.contains(published, directory)),
  );
});

export const structureMembers = Effect.fn("structureMembers")(function* structureMembers(
  root: string,
  directories: readonly string[],
) {
  const plugins = yield* pluginWorkspaces(root, directories);
  return pipe(
    directories,
    Arr.filter((directory) => directory !== ROOT_WORKSPACE && !Arr.contains(plugins, directory)),
  );
});
