import { VITE_CONFIG_FILE } from "@r_masseater/glossary";
import { CARGO_TOML_FILE } from "@r_masseater/msch-vocabulary";
import { baseName, isInside } from "@r_masseater/quinvaro";
import { readManifest } from "@r_masseater/repo-kit/package-dependencies";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { scriptFilesIn } from "./find-entries/index.ts";
import { workspaceConfigOf } from "./workspace-config-source.ts";
import { workspaceDirectories } from "./workspace-projects.ts";
import { definesCargoTest } from "./workspace-tasks.ts";

/** @hime5 msch.crate-workspaces.read-concurrency */
const READ_CONCURRENCY = 16;

const isUntestedCrate = Effect.fn(function* isUntestedCrate(
  root: string,
  directory: string,
  scripts: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const isCrate = yield* files.exists(files.join(root, directory, CARGO_TOML_FILE));
  const hasScripts = pipe(scripts, Arr.some(isInside(directory)));
  if (!isCrate || hasScripts) {
    return false;
  }
  const manifest = yield* readManifest(files.join(root, directory));
  const config = yield* workspaceConfigOf(root, directory);
  return (
    Option.exists(manifest, (found) => found.private === true) &&
    !Option.exists(config, ({ program }) => definesCargoTest(program))
  );
});

/** @internal */
export const crateWorkspaces = Effect.fn(function* crateWorkspaces(root: string) {
  const directories = yield* workspaceDirectories(root);
  const found = yield* scriptFilesIn(root);
  const scripts = pipe(
    found,
    Arr.filter((file) => baseName(file) !== VITE_CONFIG_FILE),
  );
  return yield* Effect.filter(
    directories,
    (directory) => isUntestedCrate(root, directory, scripts),
    { concurrency: READ_CONCURRENCY },
  );
});
