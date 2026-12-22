import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { decodePackageJson } from "@r_masseater/kestrion/npm";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

import { PLUGIN_FILE, workspaceProjects } from "#/workspace/index.ts";
import type { WorkspaceProject } from "#/workspace/index.ts";

import { copied, installed } from "./plugin-install.ts";
import type { Installed, Sandbox } from "./plugin-install.ts";
import { unresolvedFrom } from "./unresolved-imports.ts";

/** @hime5 msch.plugin-dependencies.install-file */
const INSTALL_DEPS_FILE = "hooks/install-deps.sh";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.plugin-dependencies.rule */
const RULE: RuleName = "plugin-dependencies";

/** @hime5 msch.plugin-dependencies.detail-lines */
const DETAIL_LINES = 3;

/** @hime5 msch.plugin-dependencies.plugin-concurrency */
const PLUGIN_CONCURRENCY = 2;

const problemFor = problemInFile(RULE);

const hasDependencies = Effect.fn(function* hasDependencies(directory: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(directory, PACKAGE_JSON_FILE));
  return pipe(
    text,
    Option.flatMap(decodePackageJson),
    Option.flatMapNullishOr(({ dependencies }) => dependencies),
    Option.exists((dependencies) => !Rec.isEmptyRecord(dependencies)),
  );
});

const shipsDependencies = Effect.fn(function* shipsDependencies(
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

const installerNotStarted = (): Installed => ({
  linked: false,
  detail: "sh could not be started.",
});

const firstLines = (detail: string): string =>
  pipe(Str.split(detail, "\n"), Arr.filter(Str.isNonEmpty), Arr.take(DETAIL_LINES), Arr.join(" "));

const installProblem = (file: string, { detail }: Installed): Problem =>
  problemFor(
    file,
    `\`sh ${INSTALL_DEPS_FILE}\` with only the plugin's committed files does not install its dependencies, and every hook of the installed plugin starts through it. ${firstLines(detail)}`,
  );

const missingInstaller = (file: string): Problem =>
  problemFor(
    file,
    `Claude Code installs a plugin's dependencies only from a committed lockfile, into every cached copy of the plugin and without the patches of pnpm-workspace.yaml. Set \`installDependencies: true\` in the plugin's \`definePlugin\`, so that msch writes ${INSTALL_DEPS_FILE}, which installs them with pnpm once into the plugin data directory.`,
  );

const unresolvedProblem = (file: string, names: readonly string[]): Problem =>
  problemFor(
    file,
    `${Arr.join(names, ", ")} cannot be resolved after ${INSTALL_DEPS_FILE} installs only the dependencies in package.json, so a hook that loads it fails in the installed plugin, where optional peers are not installed. List each package the plugin or a dependency imports in "dependencies", or bundle it into the dependency.`,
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

const checkInstalled = Effect.fn(function* checkInstalled(
  manifest: string,
  sandbox: Sandbox,
  entries: readonly string[],
) {
  const result = yield* installed(sandbox).pipe(Effect.orElseSucceed(installerNotStarted));
  if (!result.linked) {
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

const checkSandboxed = Effect.fn(function* checkSandboxed(
  root: string,
  project: WorkspaceProject,
  manifest: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const plugin = yield* fileSystem.makeTempDirectoryScoped({ prefix: "msch-plugin-" });
  const data = yield* fileSystem.makeTempDirectoryScoped({ prefix: "msch-plugin-data-" });
  const entries = yield* copied(root, project, plugin);
  return yield* checkInstalled(manifest, { plugin, data }, entries);
}, Effect.scoped);

const checkPlugin = Effect.fn(function* checkPlugin(root: string, project: WorkspaceProject) {
  const files = yield* RepositoryFiles;
  const directory = files.join(root, project.directory);
  const manifest = files.join(directory, PACKAGE_JSON_FILE);
  const installer = yield* files.exists(files.join(directory, INSTALL_DEPS_FILE));
  if (!installer) {
    return [missingInstaller(manifest)];
  }
  return yield* checkSandboxed(root, project, manifest);
});

/** @internal */
export const checkPluginDependencies = Effect.fn(function* checkPluginDependencies(root: string) {
  const projects = yield* workspaceProjects(root);
  const plugins = yield* Effect.filter(projects, (project) => shipsDependencies(root, project), {
    concurrency: "unbounded",
  });
  const found = yield* Effect.forEach(plugins, (project) => checkPlugin(root, project), {
    concurrency: PLUGIN_CONCURRENCY,
  });
  return Arr.flatten(found);
});
