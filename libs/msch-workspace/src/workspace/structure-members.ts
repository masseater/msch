import { CARGO_TOML_FILE, exempt, PLUGIN_FILE } from "@r_masseater/msch-vocabulary";
import { baseName, parent } from "@r_masseater/quinvaro";
import { matcher } from "@r_masseater/quinvaro/glob";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

import { workspaceProjects } from "./workspace-projects.ts";

/** @hime5 msch.structure-members.root-workspace */
const ROOT_WORKSPACE = ".";

/** @hime5 msch.structure-members.cargo-manifest */
const CARGO_MANIFEST = CARGO_TOML_FILE;

/** @hime5 msch.structure-members.separator */
const SEPARATOR = "/";

/** @hime5 msch.structure-members.read-concurrency */
const READ_CONCURRENCY = 16;

export const isPlugin = Effect.fn(function* isPlugin(root: string, directory: string) {
  const files = yield* RepositoryFiles;
  return yield* files.exists(files.join(root, directory, PLUGIN_FILE));
});

export const pluginWorkspaces = Effect.fn(function* pluginWorkspaces(
  root: string,
  directories: readonly string[],
) {
  return yield* Effect.filter(directories, (directory) => isPlugin(root, directory), {
    concurrency: READ_CONCURRENCY,
  });
});

export const splitPlugins = Effect.fn(function* splitPlugins(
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
  return {
    source: Arr.difference(plugins, published),
    packaged: Arr.intersection(plugins, published),
  };
});

export const structureMembers = Effect.fn(function* structureMembers(
  root: string,
  directories: readonly string[],
) {
  const plugins = yield* pluginWorkspaces(root, directories);
  return pipe(
    directories,
    Arr.filter((directory) => directory !== ROOT_WORKSPACE && !Arr.contains(plugins, directory)),
  );
});

const isWithinMembers =
  (members: readonly string[]) =>
  (directory: string): boolean =>
    pipe(
      members,
      Arr.some(
        (member) => directory === member || Str.startsWith(`${member}${SEPARATOR}`)(directory),
      ),
    );

export const crateMembers = Effect.fn(function* crateMembers(
  root: string,
  members: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const isIgnored = matcher(exempt);
  return pipe(
    listed,
    Arr.filter((file) => baseName(file) === CARGO_MANIFEST && !isIgnored(file)),
    Arr.map(parent),
    Arr.filter(isWithinMembers(members)),
    Arr.dedupe,
    Arr.sortBy(Str.Order),
  );
});
