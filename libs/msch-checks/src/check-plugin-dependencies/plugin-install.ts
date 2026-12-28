import {
  NODE_MODULES_DIRECTORY,
  PACKAGE_JSON_FILE,
  SCRIPT_EXTENSIONS,
  TEST_FILE_MARKER,
} from "@r_masseater/glossary";
import {
  JSX_MODULE_EXTENSIONS,
  PLUGIN_DEFINITION_FILE,
  SHELL_INTERPRETER,
} from "@r_masseater/msch-vocabulary";
import type { workspaceProjects } from "@r_masseater/msch-workspace/workspace";
import { modDirectories } from "@r_masseater/msch-workspace/workspace";
import { endsWithAny, hasExtension, withoutExtension } from "@r_masseater/quinvaro";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Stream, String as Str, pipe } from "effect";
import { ChildProcess } from "effect/process";

import { isConfigSource, isTestOnlyScript } from "#/check-placement/index.ts";

type WorkspaceProject = Effect.Success<ReturnType<typeof workspaceProjects>>[number];

/** @hime5 msch.plugin-install.install-file */
const INSTALL_DEPS_FILE = "hooks/install-deps.sh";

/** @hime5 msch.plugin-install.install-patches */
const INSTALL_PATCHES_DIRECTORY = "hooks/patches";

/** @hime5 msch.plugin-dependencies.source-extensions */
const SOURCE_EXTENSIONS = new Set<string>([...SCRIPT_EXTENSIONS, ...JSX_MODULE_EXTENSIONS]);

/** @hime5 msch.plugin-dependencies.test-suffixes */
const TEST_SUFFIXES = [TEST_FILE_MARKER, ".spec", `${TEST_FILE_MARKER}.fixture`];

const isSourceFile = hasExtension(SOURCE_EXTENSIONS);

const isTestFile = (name: string): boolean =>
  isSourceFile(name) &&
  (isTestOnlyScript(name) || endsWithAny(TEST_SUFFIXES)(withoutExtension(name)));

const isDevelopmentFile = (name: string): boolean =>
  name === PLUGIN_DEFINITION_FILE || isConfigSource(name);

const installs = (prefix: string, file: string): boolean =>
  file === `${prefix}${PACKAGE_JSON_FILE}` ||
  file === `${prefix}${INSTALL_DEPS_FILE}` ||
  Str.startsWith(`${prefix}${INSTALL_PATCHES_DIRECTORY}/`)(file);

const needed =
  (project: WorkspaceProject) =>
  (file: string): boolean => {
    const prefix = `${project.directory}/`;
    return Str.startsWith(prefix)(file) && (isSourceFile(file) || installs(prefix, file));
  };

const underAny =
  (directories: readonly string[]) =>
  (name: string): boolean =>
    pipe(
      directories,
      Arr.some((directory) => Str.startsWith(directory)(name)),
    );

/** @internal */
export const bundledEntries = (
  names: readonly string[],
  mods: readonly string[],
): readonly string[] =>
  pipe(
    names,
    Arr.filter(
      (name) =>
        isSourceFile(name) &&
        !isTestFile(name) &&
        !isDevelopmentFile(name) &&
        !underAny(mods)(name),
    ),
  );

/** @internal */
export const copied = Effect.fn(function* copied(
  root: string,
  project: WorkspaceProject,
  sandbox: string,
) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const copies = pipe(
    listed,
    Arr.filter(needed(project)),
    Arr.map((file) => ({
      from: files.join(root, file),
      name: files.relative(project.directory, file),
    })),
  );
  yield* Effect.forEach(
    copies,
    ({ from, name }) =>
      files.readFile(from).pipe(
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.void,
            onSome: (source) => files.writeFile(files.join(sandbox, name), source),
          }),
        ),
      ),
    { concurrency: 1, discard: true },
  );
  const mods = yield* modDirectories(files.join(root, project.directory));
  const names = pipe(
    copies,
    Arr.map(({ name }) => name),
  );
  return pipe(
    bundledEntries(names, mods),
    Arr.map((name) => files.join(sandbox, name)),
  );
});

/** @hime5 msch.plugin-dependencies.sandbox */
export interface Sandbox {
  readonly plugin: string;
  readonly data: string;
}

/** @hime5 msch.plugin-dependencies.installed */
export interface Installed {
  readonly linked: boolean;
  readonly detail: string;
}

/** @internal */
export const installed = Effect.fn(function* installed({ plugin, data }: Sandbox) {
  const handle = yield* ChildProcess.make(SHELL_INTERPRETER.sh, [INSTALL_DEPS_FILE], {
    cwd: plugin,
    env: { CLAUDE_PLUGIN_ROOT: plugin, CLAUDE_PLUGIN_DATA: data },
    extendEnv: true,
    stdin: "ignore",
    stdout: "ignore",
  });
  const detail = yield* handle.stderr.pipe(Stream.decodeText, Stream.mkString);
  yield* handle.exitCode;
  const files = yield* RepositoryFiles;
  const linked = yield* files.exists(files.join(plugin, NODE_MODULES_DIRECTORY));
  return { linked, detail } satisfies Installed;
}, Effect.scoped);
