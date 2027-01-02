import { VITE_CONFIG_FILE } from "@r_masseater/glossary";
import { collectIgnoredDirectories } from "@r_masseater/msch-workspace/ignored-directories";
import {
  crateMembers,
  indexSkillIn,
  modDirectories,
  programOf,
  splitPlugins,
  structureMembers,
  workspaceDirectories,
  writeLockedClosures,
  prefixed,
  recordedEntries,
  tasksOf,
  testsItself,
  typeAwareProjects,
} from "@r_masseater/msch-workspace/workspace";
import { readManifest } from "@r_masseater/repo-kit/package-dependencies";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import type { TestProjectInlineConfiguration } from "vite-plus";

import { lintOf, oraclesOf } from "./added-rules.ts";
import { testProjectAt, testProjectOf, vitestProjectOf } from "./test-project.ts";
import type { TestProject } from "./test-project.ts";
import { publicEntryFiles } from "./workspace-public-entries.ts";

type IgnoredDirectory = Effect.Success<ReturnType<typeof collectIgnoredDirectories>>[number];
type WorkspaceSource = Parameters<typeof lintOf>[0];
type WorkspaceTasks = ReturnType<ReturnType<typeof tasksOf>>;

/** @hime5 msch.workspace-settings.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.workspace-settings.tasks-framework */
const TASKS = "vite-tasks";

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
  readonly publicEntries: readonly string[];
  readonly deployEntries: readonly string[];
  readonly siteEntries: readonly string[];
  readonly launchedEntries: readonly string[];
  readonly alchemyRuntimeClasses: readonly string[];
}

/** @hime5 msch.workspace-settings.schema */
export interface WorkspaceSettings {
  readonly lint: WorkspaceLint;
  readonly members: readonly string[];
  readonly plugins: readonly string[];
  readonly packagedPlugins: readonly string[];
  readonly crates: readonly string[];
  readonly ignoredDirectories: readonly IgnoredDirectory[];
  readonly testProjects: readonly TestProjectInlineConfiguration[];
  readonly tasks: WorkspaceTasks;
  readonly indexSkill: Option.Option<string>;
  readonly files: readonly string[];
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
  readonly ownTests: boolean;
  readonly testProject: TestProject;
  readonly tasks: WorkspaceTasks;
  readonly publicEntries: readonly string[];
}

const settingsOf = Effect.fn(function* settingsOf(source: WorkspaceSource) {
  const lint = yield* lintOf(source);
  const oracles = yield* oraclesOf(source);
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
    ownTests,
    testProject,
    tasks,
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

const unconfiguredWorkspace = Effect.fn(function* unconfiguredWorkspace(
  root: string,
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const publicEntries = yield* publicEntryFiles(root, directory, Option.none());
  const manifest = yield* readManifest(files.join(root, directory));
  const mods = yield* modDirectories(files.join(root, directory));
  return {
    directory,
    overrides: [],
    modSources: modSourcesOf(directory, mods),
    oracles: false,
    ownTests: false,
    testProject: testProjectAt(manifest)({
      directory,
      config: false,
      mods,
      isolate: false,
    }),
    tasks: mergedTasks([]),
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
  };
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

type Used = Effect.Success<ReturnType<typeof recordedEntries>>["used"];

const fallowUses = (used: Used): WorkspaceSettings["fallow"] =>
  pipe(
    used,
    Arr.map(({ directory, names }) => {
      if (Str.isEmpty(directory)) {
        return {
          framework: [{ name: TASKS, enablers: names, toolingDependencies: names }],
        };
      }
      return { workspaces: { settings: { [directory]: { ignoreDependencies: names } } } };
    }),
  );

const entryLists = ({
  deploy,
  site,
  launched,
  runtimeClasses,
}: Effect.Success<ReturnType<typeof recordedEntries>>): Omit<
  WorkspaceLint,
  "overrides" | "mods" | "publicEntries" | "oracles"
> => ({
  deployEntries: deploy,
  siteEntries: site,
  launchedEntries: launched,
  alchemyRuntimeClasses: runtimeClasses,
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
  const members = yield* structureMembers(options.root, directories);
  const { source, packaged } = yield* splitPlugins(options.root, directories);
  const entries = yield* recordedEntries(options.root);
  const files = yield* RepositoryFiles;
  const settings: WorkspaceSettings = {
    files: yield* files.listedFiles(options.root),
    members,
    plugins: source,
    packagedPlugins: packaged,
    crates: yield* crateMembers(options.root, [...members, ...packaged]),
    ignoredDirectories: yield* collectIgnoredDirectories(options.root),
    lint: {
      ...lintListsOf(found),
      oracles: pipe(
        found,
        Arr.filter(({ oracles }) => oracles),
        Arr.map(({ directory }) => directory),
      ),
      ...entryLists(entries),
    },
    testProjects: pipe(
      found,
      Arr.filter(({ ownTests }) => !ownTests),
      Arr.map(({ testProject }) => vitestProjectOf(testProject)),
    ),
    tasks: mergedTasks(found),
    indexSkill: yield* indexSkillIn(options.root),
    fallow: [...fallowUses(entries.used), ...(yield* typeAwareProjects(options.root, directories))],
  };
  return settings;
});
