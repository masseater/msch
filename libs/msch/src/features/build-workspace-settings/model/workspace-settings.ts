import { RepositoryFiles, nodeRepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema, pipe } from "effect";
import type { OxlintOverride } from "vite-plus/lint";

import { AddedRules } from "#/shared/lib/added-rules.ts";
import { collectIgnoredDirectories } from "#/shared/lib/ignored-directories.ts";
import type { IgnoredDirectory } from "#/shared/lib/ignored-directories.ts";
import { readManifest } from "#/shared/package/index.ts";
import {
  deployEntries,
  fallowOf,
  defaultKind,
  indexSkillIn,
  kindOf,
  literalSettings,
  modDirectories,
  merged,
  sourcePlugins,
  programOf,
  settingsInvalid,
  siteEntries,
  structureMembers,
  workspaceDirectories,
  writeLockedClosures,
  prefixed,
  shadcnUiIn,
  NO_TASKS,
  tasksOf,
  testsItself,
} from "#/shared/workspace/index.ts";
import type { WorkspaceKind, WorkspaceSource, WorkspaceTasks } from "#/shared/workspace/index.ts";

import {
  MSCH_DEPENDENCIES,
  MSCH_DEV_DEPENDENCIES,
  allowancesOf,
  rootAllowances,
} from "./dependency-allowances.ts";
import type { DependencyAllowances } from "./dependency-allowances.ts";
import { sharedTestProject, testProjectOf, vitestProjectOf } from "./test-project.ts";
import type { TestProject, VitestProject } from "./test-project.ts";
import { publicEntryFiles } from "./workspace-public-entries.ts";

/**
 * Config file a workspace declares its settings in.
 * @hime5 msch.workspace-settings.config-file
 */
const CONFIG_FILE = "vite.config.ts";

/**
 * How many workspace configs are read at once.
 * @hime5 msch.workspace-settings.read-concurrency
 */
const READ_CONCURRENCY = 16;

/**
 * Path of the lint settings in a vite config.
 * @hime5 msch.workspace-settings.lint-path
 */
const MSCH_LINT = ["msch", "lint"] as const;

/** Reads the rules of a lint override, refusing any that weaken the preset. */
const decodeRules = Schema.decodeUnknownEffect(AddedRules);

/** Optional list of path patterns. */
const Names = Schema.String.pipe(Schema.Array, Schema.optional);

/** A lint override as a workspace writes it, with paths relative to the workspace. */
const WorkspaceOverride = Schema.Struct({
  files: Schema.Array(Schema.String),
  excludeFiles: Names,
  rules: Schema.Record(Schema.String, Schema.Unknown),
});

/** Lint settings a workspace may declare. */
const WorkspaceLintSettings = Schema.Struct({
  overrides: WorkspaceOverride.pipe(Schema.Array, Schema.optional),
});

/** Lint settings gathered from every workspace, with paths relative to the repository. */
export interface WorkspaceLint {
  readonly overrides: readonly OxlintOverride[];
  readonly shadcnUi: readonly string[];
  readonly publicEntries: readonly string[];
  readonly deployEntries: readonly string[];
  readonly siteEntries: readonly string[];
}

/** Everything the repository-wide config needs to know about the workspaces. */
export interface WorkspaceSettings {
  readonly lint: WorkspaceLint;
  readonly members: readonly string[];
  readonly plugins: readonly string[];
  readonly ignoredDirectories: readonly IgnoredDirectory[];
  readonly testProjects: readonly VitestProject[];
  readonly tasks: WorkspaceTasks;
  readonly devDependencies: DependencyAllowances;
  readonly dependencies: DependencyAllowances;
  readonly indexSkill: Option.Option<string>;
  readonly fallow: readonly Readonly<Record<string, unknown>>[];
  readonly kinds: Readonly<Record<string, WorkspaceKind>>;
}

/** Where the repository whose workspace settings are read is. */
export interface SettingsOptions {
  readonly root: string;
}

/** Settings of one workspace, before they are merged with the others. */
interface Workspace {
  readonly directory: string;
  readonly overrides: readonly OxlintOverride[];
  readonly devDependencies: DependencyAllowances;
  readonly dependencies: DependencyAllowances;
  readonly ownTests: boolean;
  readonly testProject: TestProject;
  readonly tasks: WorkspaceTasks;
  readonly publicEntries: readonly string[];
  readonly fallow: readonly Readonly<Record<string, unknown>>[];
  readonly kind: WorkspaceKind;
}

/** Turns a workspace's lint override into one whose paths are relative to the repository. */
const overrideOf = Effect.fn("overrideOf")(function* overrideOf(
  source: WorkspaceSource,
  override: typeof WorkspaceOverride.Type,
) {
  const { file, directory } = source;
  const rules = yield* decodeRules(override.rules).pipe(
    Effect.mapError((error) => settingsInvalid(file)(error.message)),
  );
  const files = pipe(override.files, Arr.map(prefixed(directory)));
  return pipe(
    Option.fromUndefinedOr(override.excludeFiles),
    Option.match({
      onNone: (): OxlintOverride => ({ files, rules }),
      onSome: (excluded): OxlintOverride => ({
        files,
        excludeFiles: pipe(excluded, Arr.map(prefixed(directory))),
        rules,
      }),
    }),
  );
});

/** Reads the lint settings of a workspace config. */
const lintOf = Effect.fn("lintOf")(function* lintOf(source: WorkspaceSource) {
  const settings = yield* literalSettings({
    source,
    path: MSCH_LINT,
    decode: Schema.decodeUnknownEffect(WorkspaceLintSettings, { onExcessProperty: "error" }),
  });
  const lint = Option.getOrElse(settings, (): typeof WorkspaceLintSettings.Type => ({}));
  const overrides = yield* Effect.forEach(
    lint.overrides ?? [],
    (override) => overrideOf(source, override),
    { concurrency: 1 },
  );
  return { overrides };
});

/** Reads every setting of a workspace from its config and manifest. */
const settingsOf = Effect.fn("settingsOf")(function* settingsOf(source: WorkspaceSource) {
  const lint = yield* lintOf(source);
  const devDependencies = yield* allowancesOf(source, MSCH_DEV_DEPENDENCIES);
  const dependencies = yield* allowancesOf(source, MSCH_DEPENDENCIES);
  const ownTests = testsItself(source.program);
  const files = yield* RepositoryFiles;
  const manifest = yield* readManifest(files.dirname(source.file));
  const tasks = tasksOf(manifest)(source.program);
  const testProject = yield* testProjectOf(source, `${source.directory}/${CONFIG_FILE}`, manifest);
  return {
    directory: source.directory,
    ...lint,
    devDependencies,
    dependencies,
    ownTests,
    testProject,
    tasks,
  };
});

/** Builds the settings of a workspace that has no config file. */
const unconfiguredWorkspace = Effect.fn("unconfiguredWorkspace")(function* unconfiguredWorkspace(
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
    fallow: [],
    devDependencies: {},
    dependencies: {},
    ownTests: false,
    testProject: sharedTestProject(manifest)({ directory, config: false, mods }),
    tasks: NO_TASKS,
    publicEntries,
    kind: defaultKind(directory),
  };
});

/** Reads the settings of the workspace in a directory, with or without a config. */
const workspaceIn = Effect.fn("workspaceIn")(function* workspaceIn(
  options: SettingsOptions,
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const file = files.join(options.root, directory, CONFIG_FILE);
  const text = yield* files.readFile(file);
  if (Option.isNone(text)) {
    return yield* unconfiguredWorkspace(options.root, directory);
  }
  const program = yield* programOf(file, text.value);
  const source = { file, directory, program };
  return {
    ...(yield* settingsOf(source)),
    publicEntries: yield* publicEntryFiles(options.root, directory, Option.some(program)),
    fallow: yield* fallowOf(source),
    kind: yield* kindOf(source),
  };
});

/** Merges the tasks of the workspaces into one list per task kind. */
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

/** Merges the dependency allowances of the workspaces. */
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

/** Reads the settings of every workspace and merges them for the repository. */
const collectWorkspaceSettings = Effect.fn("collectWorkspaceSettings")(
  function* collectWorkspaceSettings(options: SettingsOptions) {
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
    return {
      members: yield* structureMembers(options.root, directories),
      plugins: yield* sourcePlugins(options.root, directories),
      ignoredDirectories: yield* collectIgnoredDirectories(options.root),
      lint: {
        overrides: pipe(
          found,
          Arr.flatMap(({ overrides }) => overrides),
        ),
        shadcnUi: Arr.getSomes(shadcnUi),
        publicEntries: pipe(
          found,
          Arr.flatMap(({ publicEntries }) => publicEntries),
        ),
        deployEntries: yield* deployEntries(options.root),
        siteEntries: yield* siteEntries(options.root),
      },
      testProjects: pipe(
        found,
        Arr.filter(({ ownTests }) => !ownTests),
        Arr.map(({ testProject }) => vitestProjectOf(testProject)),
      ),
      tasks: mergedTasks(found),
      ...mergedAllowances([...found, yield* rootAllowances(options.root)]),
      indexSkill: yield* indexSkillIn(options.root),
      fallow: pipe(
        found,
        Arr.flatMap(({ fallow }) => fallow),
      ),
      kinds: Rec.fromEntries(
        pipe(
          found,
          Arr.map(({ directory, kind }) => [directory, kind] as const),
        ),
      ),
    };
  },
);

/** Reads the workspace settings of a repository for a vite config, which awaits a promise. */
export const workspaceSettings = (options: SettingsOptions): Promise<WorkspaceSettings> =>
  Effect.runPromise(collectWorkspaceSettings(options).pipe(Effect.provide(nodeRepositoryFiles)));

export type { WorkspaceTasks } from "#/shared/workspace/index.ts";
