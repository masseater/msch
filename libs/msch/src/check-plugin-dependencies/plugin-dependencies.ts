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
import { extname } from "pathe";

import { isTestOnlyScript } from "#/check-placement/index.ts";
import { modDirectories, workspaceProjects } from "#/workspace/index.ts";
import type { WorkspaceProject } from "#/workspace/index.ts";

import { unresolvedFrom } from "./unresolved-imports.ts";

/** @hime5 msch.plugin-dependencies.rule */
const RULE: RuleName = "plugin-dependencies";

/** @hime5 msch.plugin-dependencies.plugin-file */
const PLUGIN_FILE = ".claude-plugin/plugin.json";

/** @hime5 msch.plugin-dependencies.lock-file */
const LOCK_FILE = "bun.lock";

/** @hime5 msch.plugin-dependencies.source-extensions */
const SOURCE_EXTENSIONS = new Set([
  ".js",
  ".jsx",
  ".mjs",
  ".mjsx",
  ".cjs",
  ".cjsx",
  ".ts",
  ".tsx",
  ".mts",
  ".mtsx",
  ".cts",
  ".ctsx",
]);

/** @hime5 msch.plugin-dependencies.test-suffixes */
const TEST_SUFFIXES = [".test", ".spec", ".test.fixture"];

/** @hime5 msch.plugin-dependencies.success */
const SUCCESS = 0;

/** @hime5 msch.plugin-dependencies.not-started */
const NOT_STARTED = -1;

/** @hime5 msch.plugin-dependencies.detail-lines */
const DETAIL_LINES = 3;

/** @hime5 msch.plugin-dependencies.plugin-concurrency */
const PLUGIN_CONCURRENCY = 2;

const problemFor = problemInFile(RULE);

const isSourceFile = (name: string): boolean => SOURCE_EXTENSIONS.has(extname(name));

/** @hime5 msch.plugin-dependencies.start */
const START = 0;

const isTestFile = (name: string): boolean => {
  const extension = extname(name);
  if (!SOURCE_EXTENSIONS.has(extension)) {
    return false;
  }
  const stem = Str.slice(START, -extension.length)(name);
  return (
    isTestOnlyScript(name) ||
    pipe(
      TEST_SUFFIXES,
      Arr.some((suffix) => Str.endsWith(suffix)(stem)),
    )
  );
};

/** @hime5 msch.plugin-dependencies.installed */
interface Installed {
  readonly code: number;
  readonly detail: string;
}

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

const needed =
  (project: WorkspaceProject) =>
  (file: string): boolean => {
    const prefix = `${project.directory}/`;
    return (
      Str.startsWith(prefix)(file) &&
      (isSourceFile(file) ||
        file === `${prefix}${PACKAGE_JSON_FILE}` ||
        file === `${prefix}${LOCK_FILE}`)
    );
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
    Arr.filter((name) => isSourceFile(name) && !isTestFile(name) && !underAny(mods)(name)),
  );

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

const bunNotStarted = (): Installed => ({
  code: NOT_STARTED,
  detail:
    "bun could not be started. Install bun, because Claude Code installs plugin dependencies with it.",
});

const firstLines = (detail: string): string =>
  pipe(Str.split(detail, "\n"), Arr.filter(Str.isNonEmpty), Arr.take(DETAIL_LINES), Arr.join(" "));

const installProblem = (file: string, { detail }: Installed): Problem =>
  problemFor(
    file,
    `\`bun install --frozen-lockfile\` with only package.json and ${LOCK_FILE} fails, and Claude Code installs a plugin's dependencies this way. ${firstLines(detail)}`,
  );

const missingLock = (file: string): Problem =>
  problemFor(
    file,
    `Claude Code installs a plugin's dependencies from package.json and a lockfile only. Commit ${LOCK_FILE}, which \`bun install\` writes in the plugin directory.`,
  );

const unresolvedProblem = (file: string, names: readonly string[]): Problem =>
  problemFor(
    file,
    `${Arr.join(names, ", ")} cannot be resolved after installing only the dependencies in package.json and ${LOCK_FILE}, so a hook that loads it fails in the plugin cache, where optional peers are not installed. List each package the plugin or a dependency imports in "dependencies", or bundle it into the dependency.`,
  );

const bundleProblem = (file: string, detail: string): Problem =>
  problemFor(
    file,
    `A source of the plugin does not bundle against the installed dependencies. ${detail}`,
  );

const unresolvedProblems = (file: string, names: readonly string[]): readonly Problem[] => {
  if (Arr.isReadonlyArrayEmpty(names)) {
    return [];
  }
  return [unresolvedProblem(file, names)];
};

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

/** @internal */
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
