import { VITE_CONFIG_FILE } from "@r_masseater/glossary";
import { collectIgnoredDirectories } from "@r_masseater/msch-workspace/ignored-directories";
import {
  crateMembers,
  fallowOf,
  indexSkillIn,
  modDirectories,
  merged,
  sourcePlugins,
  programOf,
  structureMembers,
  workspaceDirectories,
  writeLockedClosures,
  prefixed,
  shadcnUiIn,
  recordedEntries,
  tasksOf,
  testsItself,
  typeAwareProjects,
} from "@r_masseater/msch-workspace/workspace";
import { readManifest } from "@r_masseater/repo-kit/package-dependencies";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { EMPTY_TASKS, lintOf, oraclesOf } from "./added-rules.ts";
import {
  MSCH_DEPENDENCIES,
  MSCH_DEV_DEPENDENCIES,
  allowancesOf,
  rootAllowances,
} from "./dependency-allowances.ts";
import type { DependencyAllowances } from "./dependency-allowances.ts";
import { testProjectAt, testProjectOf, vitestConfigIn, vitestProjectOf } from "./test-project.ts";
import type { TestProject, VitestProject } from "./test-project.ts";
import { publicEntryFiles } from "./workspace-public-entries.ts";

type IgnoredDirectory = Effect.Success<ReturnType<typeof collectIgnoredDirectories>>[number];
type WorkspaceSource = Parameters<typeof lintOf>[0];
type WorkspaceTasks = ReturnType<ReturnType<typeof tasksOf>>;

/** @hime5 msch.workspace-settings.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.workspace-settings.mod-sources */
const MOD_SOURCES = "**/*.{ts,tsx}";

const modSourcesOf = (directory: string, mods: readonly string[]): readonly string[] =>
  pipe(
    mods,
    Arr.map((mod) => prefixed(directory)(`${mod}${MOD_SOURCES}`)),
  );

/** @hime5 msch.workspace-settings.workspace-lint */
export interface WorkspaceLint {
  readonly overrides: Effect.Success<ReturnType<typeof lintOf>>["overrides"];
  readonly mods: readonly string[];
  readonly oracles: readonly string[];
  readonly shadcnUi: readonly string[];
  readonly publicEntries: readonly string[];
  readonly deployEntries: readonly string[];
  readonly siteEntries: readonly string[];
  readonly launchedEntries: readonly string[];
  readonly alchemyRuntimeClasses: readonly string[];
}

/** @hime5 msch-checks.workspace-settings.schema */
export interface WorkspaceSettings {
  readonly lint: WorkspaceLint;
  readonly members: readonly string[];
  readonly plugins: readonly string[];
  readonly crates: readonly string[];
  readonly ignoredDirectories: readonly IgnoredDirectory[];
  readonly testProjects: readonly VitestProject[];
  readonly tasks: WorkspaceTasks;
  readonly devDependencies: DependencyAllowances;
  readonly dependencies: DependencyAllowances;
  readonly indexSkill: Option.Option<string>;
  readonly fallow: readonly Readonly<Record<string, unknown>>[];
}

/** @hime5 msch.workspace-settings.settings-options */
export interface SettingsOptions {
  readonly root: string;
}

/** @hime5 msch.workspace-settings.workspace */
interface Workspace {
  readonly directory: string;
  readonly overrides: Effect.Success<ReturnType<typeof lintOf>>["overrides"];
  readonly modSources: readonly string[];
  readonly oracles: boolean;
  readonly devDependencies: DependencyAllowances;
  readonly dependencies: DependencyAllowances;
  readonly ownTests: boolean;
  readonly testProject: TestProject;
  readonly tasks: WorkspaceTasks;
  readonly publicEntries: readonly string[];
  readonly fallow: readonly Readonly<Record<string, unknown>>[];
}

const settingsOf = Effect.fn(function* settingsOf(source: WorkspaceSource) {
  const lint = yield* lintOf(source);
  const oracles = yield* oraclesOf(source);
  const devDependencies = yield* allowancesOf(source, MSCH_DEV_DEPENDENCIES);
  const dependencies = yield* allowancesOf(source, MSCH_DEPENDENCIES);
  const ownTests = testsItself(source.program);
  const files = yield* RepositoryFiles;
  const manifest = yield* readManifest(files.dirname(source.file));
  const tasks = tasksOf(manifest)(source.program);
  const testProject = yield* testProjectOf(
    source,
    `${source.directory}/${VITE_CONFIG_FILE}`,
    manifest,
  );
  return {
    directory: source.directory,
    ...lint,
    oracles,
    devDependencies,
    dependencies,
    ownTests,
    testProject,
    tasks,
  };
});

const unconfiguredWorkspace = Effect.fn(function* unconfiguredWorkspace(
  root: string,
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const publicEntries = yield* publicEntryFiles(root, directory, Option.none());
  const manifest = yield* readManifest(files.join(root, directory));
  const mods = yield* modDirectories(files.join(root, directory));
  const vitestConfig = yield* vitestConfigIn(root, directory);
  return {
    directory,
    overrides: [],
    modSources: modSourcesOf(directory, mods),
    oracles: false,
    fallow: [],
    devDependencies: {},
    dependencies: {},
    ownTests: false,
    testProject: testProjectAt(manifest)({
      directory,
      config: Option.getOrElse(vitestConfig, () => false as const),
      mods,
      isolate: false,
    }),
    tasks: EMPTY_TASKS,
    publicEntries,
  };
});

const workspaceIn = Effect.fn(function* workspaceIn(options: SettingsOptions, directory: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(options.root, directory, VITE_CONFIG_FILE);
  const text = yield* files.readFile(file);
  if (Option.isNone(text)) {
    return yield* unconfiguredWorkspace(options.root, directory);
  }
  const program = yield* programOf(file, text.value);
  const source = { file, directory, program };
  const settings = yield* settingsOf(source);
  const mods = yield* modDirectories(files.join(options.root, directory));
  return {
    ...settings,
    modSources: modSourcesOf(directory, mods),
    publicEntries: yield* publicEntryFiles(options.root, directory, Option.some(program)),
    fallow: yield* fallowOf(source),
  };
});

const mergedTasks = (found: readonly { readonly tasks: WorkspaceTasks }[]): WorkspaceTasks => ({
  verify: pipe(
    found,
    Arr.flatMap(({ tasks }) => tasks.verify),
  ),
  test: pipe(
    found,
    Arr.flatMap(({ tasks }) => tasks.test),
  ),
  native: pipe(
    found,
    Arr.flatMap(({ tasks }) => tasks.native),
  ),
});

const mergedAllowances = (
  found: readonly Pick<Workspace, "devDependencies" | "dependencies">[],
): Pick<Workspace, "devDependencies" | "dependencies"> => ({
  devDependencies: merged(
    pipe(
      found,
      Arr.map(({ devDependencies }) => devDependencies),
    ),
  ),
  dependencies: merged(
    pipe(
      found,
      Arr.map(({ dependencies }) => dependencies),
    ),
  ),
});

const lintListsOf = (
  found: readonly Pick<Workspace, "overrides" | "modSources" | "publicEntries">[],
): Pick<WorkspaceLint, "overrides" | "mods" | "publicEntries"> => ({
  overrides: pipe(
    found,
    Arr.flatMap(({ overrides }) => overrides),
  ),
  mods: pipe(
    found,
    Arr.flatMap(({ modSources }) => modSources),
  ),
  publicEntries: pipe(
    found,
    Arr.flatMap(({ publicEntries }) => publicEntries),
  ),
});

const fallowsOf = (found: readonly Pick<Workspace, "fallow">[]): Workspace["fallow"] =>
  pipe(
    found,
    Arr.flatMap(({ fallow }) => fallow),
  );

const entryLists = Effect.fn(function* entryLists(root: string) {
  const { deploy, site, launched, runtimeClasses } = yield* recordedEntries(root);
  return {
    deployEntries: deploy,
    siteEntries: site,
    launchedEntries: launched,
    alchemyRuntimeClasses: runtimeClasses,
  };
});

export const collectWorkspaceSettings = Effect.fn(function* collectWorkspaceSettings(
  options: SettingsOptions,
) {
  yield* Effect.ignore(writeLockedClosures(options.root));
  const directories = yield* workspaceDirectories(options.root);
  const found: readonly Workspace[] = yield* Effect.forEach(
    directories,
    (directory) => workspaceIn(options, directory),
    { concurrency: READ_CONCURRENCY },
  );
  const shadcnUi = yield* Effect.forEach(
    directories,
    (directory) => shadcnUiIn(options.root, directory),
    { concurrency: READ_CONCURRENCY },
  );
  const members = yield* structureMembers(options.root, directories);
  return {
    members,
    plugins: yield* sourcePlugins(options.root, directories),
    crates: yield* crateMembers(options.root, members),
    ignoredDirectories: yield* collectIgnoredDirectories(options.root),
    lint: {
      ...lintListsOf(found),
      oracles: pipe(
        found,
        Arr.filter(({ oracles }) => oracles),
        Arr.map(({ directory }) => directory),
      ),
      shadcnUi: Arr.getSomes(shadcnUi),
      ...(yield* entryLists(options.root)),
    },
    testProjects: pipe(
      found,
      Arr.filter(({ ownTests }) => !ownTests),
      Arr.map(({ testProject }) => vitestProjectOf(testProject)),
    ),
    tasks: mergedTasks(found),
    ...mergedAllowances([...found, yield* rootAllowances(options.root)]),
    indexSkill: yield* indexSkillIn(options.root),
    fallow: [...fallowsOf(found), ...(yield* typeAwareProjects(options.root, directories))],
  };
});
