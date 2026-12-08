import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Record as Rec,
  Stream,
  String as Str,
  pipe,
} from "effect";
import { ChildProcess } from "effect/process";

import { modDirectories, workspaceProjects } from "#/shared/workspace/index.ts";
import type { WorkspaceProject } from "#/shared/workspace/index.ts";

import { unresolvedFrom } from "./unresolved-imports.ts";

/**
 * Rule name under which a plugin whose dependencies do not install is reported.
 * @hime5 msch.plugin-dependencies.rule
 */
const RULE: RuleName = "plugin-dependencies";

/**
 * Manifest that marks a directory as a Claude Code plugin.
 * @hime5 msch.plugin-dependencies.plugin-file
 */
const PLUGIN_FILE = ".claude-plugin/plugin.json";

/**
 * Lockfile that Claude Code installs plugin dependencies from.
 * @hime5 msch.plugin-dependencies.lock-file
 */
const LOCK_FILE = "bun.lock";

/**
 * Name of a JavaScript or TypeScript source file.
 * @hime5 msch.plugin-dependencies.source-file
 */
const SOURCE_FILE = /\.[cm]?[jt]sx?$/u;

/**
 * Name of a test or test support file, which the plugin does not ship.
 * @hime5 msch.plugin-dependencies.test-file
 */
const TEST_FILE = /\.(?:test|spec)(?:\.support)?\.[cm]?[jt]sx?$/u;

/**
 * Exit code of an install that worked.
 * @hime5 msch.plugin-dependencies.success
 */
const SUCCESS = 0;

/**
 * Exit code given to an install that could not start.
 * @hime5 msch.plugin-dependencies.not-started
 */
const NOT_STARTED = -1;

/**
 * Lines of installer output that a finding quotes.
 * @hime5 msch.plugin-dependencies.detail-lines
 */
const DETAIL_LINES = 3;

/**
 * How many plugins are installed at once.
 * @hime5 msch.plugin-dependencies.plugin-concurrency
 */
const PLUGIN_CONCURRENCY = 2;

/** Builds a plugin dependency finding for a whole file. */
const problemFor = problemInFile(RULE);

/** Exit code and output of a plugin install. */
interface Installed {
  readonly code: number;
  readonly detail: string;
}

/** Tells whether a package.json declares runtime dependencies. */
const hasDependencies = Effect.fn("hasDependencies")(function* hasDependencies(directory: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(directory, PACKAGE_JSON_FILE));
  return pipe(
    text,
    Option.flatMap(decodePackageJson),
    Option.flatMapNullishOr(({ dependencies }) => dependencies),
    Option.exists((dependencies) => !Rec.isEmptyRecord(dependencies)),
  );
});

/** Tells whether a workspace is a plugin that Claude Code installs dependencies for. */
const shipsDependencies = Effect.fn("shipsDependencies")(function* shipsDependencies(
  root: string,
  project: WorkspaceProject,
) {
  if (project.published) {
    return false;
  }
  const files = yield* RepositoryFiles;
  const directory = files.join(root, project.directory);
  const plugin = yield* files.exists(files.join(directory, PLUGIN_FILE));
  if (!plugin) {
    return false;
  }
  return yield* hasDependencies(directory);
});

/** Tells whether a file of the repository belongs in the plugin's install sandbox. */
const needed =
  (project: WorkspaceProject) =>
  (file: string): boolean => {
    const prefix = `${project.directory}/`;
    return (
      Str.startsWith(prefix)(file) &&
      (SOURCE_FILE.test(file) ||
        file === `${prefix}${PACKAGE_JSON_FILE}` ||
        file === `${prefix}${LOCK_FILE}`)
    );
  };

/** Tells whether a path lies under any of the directories. */
const underAny =
  (directories: readonly string[]) =>
  (name: string): boolean =>
    pipe(
      directories,
      Arr.some((directory) => Str.startsWith(directory)(name)),
    );

/**
 * Lists the source files of a plugin that must bundle against its dependencies, leaving out tests
 * and mods.
 * @internal
 */
export const bundledEntries = (
  names: readonly string[],
  mods: readonly string[],
): readonly string[] =>
  pipe(
    names,
    Arr.filter((name) => SOURCE_FILE.test(name) && !TEST_FILE.test(name) && !underAny(mods)(name)),
  );

/** Copies the files a plugin ships into a sandbox, as the plugin cache would hold them. */
const copied = Effect.fn("copied")(function* copied(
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

/** Installs the sandbox's dependencies the way Claude Code does. */
const installed = Effect.fn("installed")(function* installed(sandbox: string) {
  const handle = yield* ChildProcess.make("bun", ["install", "--frozen-lockfile"], {
    cwd: sandbox,
    extendEnv: true,
    stdin: "ignore",
    stdout: "ignore",
  });
  const detail = yield* handle.stderr.pipe(Stream.decodeText(), Stream.mkString);
  const code = yield* handle.exitCode;
  return { code: Number(code), detail } satisfies Installed;
}, Effect.scoped);

/** Install result when bun could not be started. */
const bunNotStarted = (): Installed => ({
  code: NOT_STARTED,
  detail:
    "bun could not be started. Install bun, because Claude Code installs plugin dependencies with it.",
});

/** Keeps the first non-empty lines of installer output. */
const firstLines = (detail: string): string =>
  pipe(Str.split(detail, "\n"), Arr.filter(Str.isNonEmpty), Arr.take(DETAIL_LINES), Arr.join(" "));

/** Reports that the frozen install of a plugin fails. */
const installProblem = (file: string, { detail }: Installed): Problem =>
  problemFor(
    file,
    `\`bun install --frozen-lockfile\` with only package.json and ${LOCK_FILE} fails, and Claude Code installs a plugin's dependencies this way. ${firstLines(detail)}`,
  );

/** Reports that a plugin with dependencies has no lockfile. */
const missingLock = (file: string): Problem =>
  problemFor(
    file,
    `Claude Code installs a plugin's dependencies from package.json and a lockfile only. Commit ${LOCK_FILE}, which \`bun install\` writes in the plugin directory.`,
  );

/** Reports packages that the plugin imports but the install does not bring. */
const unresolvedProblem = (file: string, names: readonly string[]): Problem =>
  problemFor(
    file,
    `${Arr.join(names, ", ")} cannot be resolved after installing only the dependencies in package.json and ${LOCK_FILE}, so a hook that loads it fails in the plugin cache, where optional peers are not installed. List each package the plugin or a dependency imports in "dependencies", or bundle it into the dependency.`,
  );

/** Reports a plugin source that does not bundle against its installed dependencies. */
const bundleProblem = (file: string, detail: string): Problem =>
  problemFor(
    file,
    `A source of the plugin does not bundle against the installed dependencies. ${detail}`,
  );

/** Reports the unresolved packages, when there are any. */
const unresolvedProblems = (file: string, names: readonly string[]): readonly Problem[] => {
  if (Arr.isReadonlyArrayEmpty(names)) {
    return [];
  }
  return [unresolvedProblem(file, names)];
};

/** Installs a plugin sandbox and reports a failed install or imports that stay unresolved. */
const checkInstalled = Effect.fn("checkInstalled")(function* checkInstalled(
  manifest: string,
  sandbox: string,
  entries: readonly string[],
) {
  const result = yield* installed(sandbox).pipe(Effect.orElseSucceed(bunNotStarted));
  if (result.code !== SUCCESS) {
    return [installProblem(manifest, result)];
  }
  if (!Arr.isReadonlyArrayNonEmpty(entries)) {
    return [];
  }
  return yield* unresolvedFrom(entries).pipe(
    Effect.match({
      onFailure: (detail): readonly Problem[] => [bundleProblem(manifest, detail)],
      onSuccess: (names) => unresolvedProblems(manifest, names),
    }),
  );
});

/** Checks that one plugin installs and resolves the way Claude Code loads it. */
const checkPlugin = Effect.fn("checkPlugin")(function* checkPlugin(
  root: string,
  project: WorkspaceProject,
) {
  const files = yield* RepositoryFiles;
  const fileSystem = yield* FileSystem.FileSystem;
  const directory = files.join(root, project.directory);
  const manifest = files.join(directory, PACKAGE_JSON_FILE);
  const locked = yield* files.exists(files.join(directory, LOCK_FILE));
  if (!locked) {
    return [missingLock(manifest)];
  }
  const sandbox = yield* fileSystem.makeTempDirectoryScoped({ prefix: "msch-plugin-" });
  const entries = yield* copied(root, project, sandbox);
  return yield* checkInstalled(manifest, sandbox, entries);
}, Effect.scoped);

/**
 * Reports plugins whose dependencies would not install or resolve in the plugin cache.
 * @internal
 */
export const checkPluginDependencies = Effect.fn("checkPluginDependencies")(
  function* checkPluginDependencies(root: string) {
    const projects = yield* workspaceProjects(root);
    const plugins = yield* Effect.filter(projects, (project) => shipsDependencies(root, project), {
      concurrency: "unbounded",
    });
    const found = yield* Effect.forEach(plugins, (project) => checkPlugin(root, project), {
      concurrency: PLUGIN_CONCURRENCY,
    });
    return Arr.flatten(found);
  },
);
