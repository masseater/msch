import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";
import type { OxlintOverride } from "vite-plus/lint";

import { AddedRules } from "#/build-workspace-settings/added-rules.ts";
import { collectIgnoredDirectories } from "#/ignored-directories.ts";
import type { IgnoredDirectory } from "#/ignored-directories.ts";
import { readManifest } from "#/package/index.ts";
import {
  crateMembers,
  fallowOf,
  indexSkillIn,
  literalSettings,
  modDirectories,
  merged,
  sourcePlugins,
  programOf,
  settingsInvalid,
  structureMembers,
  workspaceDirectories,
  writeLockedClosures,
  prefixed,
  shadcnUiIn,
  recordedEntries,
  NO_TASKS,
  tasksOf,
  testsItself,
  typeAwareProjects,
} from "#/workspace/index.ts";
import type { WorkspaceSource, WorkspaceTasks } from "#/workspace/index.ts";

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

/** @hime5 msch.workspace-settings.config-file */
const CONFIG_FILE = "vite.config.ts";

/** @hime5 msch.workspace-settings.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.workspace-settings.lint-path */
const MSCH_LINT = ["msch", "lint"] as const;

/** @hime5 msch.workspace-settings.oracles-path */
export const MSCH_ORACLES = ["msch", "oracles"] as const;

/** @hime5 msch.workspace-settings.mod-sources */
const MOD_SOURCES = "**/*.{ts,tsx}";

const modSourcesOf = (directory: string, mods: readonly string[]): readonly string[] =>
  pipe(
    mods,
    Arr.map((mod) => prefixed(directory)(`${mod}${MOD_SOURCES}`)),
  );

const decodeRules = Schema.decodeUnknownEffect(AddedRules);

/** @hime5 msch.workspace-settings.names */
const Names = Schema.String.pipe(Schema.Array, Schema.optional);

/** @hime5 msch.workspace-settings.workspace-override */
const WorkspaceOverride = Schema.Struct({
  files: Schema.Array(Schema.String),
  excludeFiles: Names,
  rules: Schema.Record(Schema.String, Schema.Unknown),
});

/** @hime5 msch.workspace-settings.workspace-lint-settings */
const WorkspaceLintSettings = Schema.Struct({
  overrides: WorkspaceOverride.pipe(Schema.Array, Schema.optional),
});

/** @hime5 msch.workspace-settings.workspace-lint */
export interface WorkspaceLint {
  readonly overrides: readonly OxlintOverride[];
  readonly mods: readonly string[];
  readonly oracles: readonly string[];
  readonly shadcnUi: readonly string[];
  readonly publicEntries: readonly string[];
  readonly deployEntries: readonly string[];
  readonly siteEntries: readonly string[];
  readonly launchedEntries: readonly string[];
  readonly alchemyRuntimeClasses: readonly string[];
}

/** @hime5 msch.workspace-settings.workspace-settings */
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
  readonly overrides: readonly OxlintOverride[];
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

const overrideOf = Effect.fn(function* overrideOf(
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

const lintOf = Effect.fn(function* lintOf(source: WorkspaceSource) {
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

const oraclesOf = Effect.fn(function* oraclesOf(source: WorkspaceSource) {
  const settings = yield* literalSettings({
    source,
    path: MSCH_ORACLES,
    decode: Schema.decodeUnknownEffect(Schema.Literal(true)),
  });
  return Option.isSome(settings);
});

const settingsOf = Effect.fn(function* settingsOf(source: WorkspaceSource) {
  const lint = yield* lintOf(source);
  const oracles = yield* oraclesOf(source);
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
    tasks: NO_TASKS,
    publicEntries,
  };
});

const workspaceIn = Effect.fn(function* workspaceIn(options: SettingsOptions, directory: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(options.root, directory, CONFIG_FILE);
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

export type { WorkspaceTasks } from "#/workspace/index.ts";
