import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, Schema, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import { literalSettings, modDirectories } from "#/shared/workspace/index.ts";
import type { WorkspaceSource } from "#/shared/workspace/index.ts";

/**
 * Path of the setting that turns off test isolation for a workspace.
 * @hime5 msch.test-project.test-isolation
 */
const TEST_ISOLATION = ["test", "isolate"] as const;

/**
 * A Vitest project that shares one worker across test files because the workspace turned isolation
 * off.
 */
export interface SharedTestProject {
  readonly extends: string | false;
  readonly root: string;
  readonly test: {
    readonly name: string;
    readonly isolate: false;
    readonly exclude?: readonly string[];
  };
}

/** A Vitest project, as a config path or as an inline project with isolation turned off. */
export type TestProject = string | SharedTestProject;

/**
 * Where a workspace's tests live: its directory, its config and the mod directories to leave out.
 */
export interface ProjectPlace {
  readonly directory: string;
  readonly config: string | false;
  readonly mods: readonly string[];
}

/**
 * Directories Vitest never looks for tests in.
 * @hime5 msch.test-project.default-exclude
 */
const DEFAULT_EXCLUDE = ["**/node_modules/**", "**/.git/**"];

/** Leaves the mod directories out of a test project, since their tests run in their own project. */
const excludeOf = (mods: readonly string[]): { readonly exclude?: readonly string[] } =>
  pipe(
    mods,
    Option.liftPredicate(Arr.isReadonlyArrayNonEmpty),
    Option.match({
      onNone: () => ({}),
      onSome: (directories) => ({
        exclude: [
          ...DEFAULT_EXCLUDE,
          ...pipe(
            directories,
            Arr.map((directory) => `${directory}**/*.test.{ts,tsx}`),
          ),
        ],
      }),
    }),
  );

/** Builds the inline Vitest project of a workspace that turned isolation off. */
export const sharedTestProject =
  (manifest: Option.Option<PackageJson>) =>
  ({ directory, config, mods }: ProjectPlace): TestProject => ({
    extends: config,
    root: directory,
    test: {
      name: pipe(
        manifest,
        Option.flatMap(({ name }) => Option.fromUndefinedOr(name)),
        Option.getOrElse(() => directory),
      ),
      isolate: false,
      ...excludeOf(mods),
    },
  });

/**
 * Picks the Vitest project of a workspace, inline when it turned isolation off and its config path
 * otherwise.
 */
export const testProjectOf = Effect.fn("testProjectOf")(function* testProjectOf(
  source: WorkspaceSource,
  config: string,
  manifest: Option.Option<PackageJson>,
) {
  const isolated = yield* literalSettings({
    source,
    path: TEST_ISOLATION,
    decode: Schema.decodeUnknownEffect(Schema.Boolean),
  });
  if (Option.getOrElse(isolated, () => false)) {
    return source.directory;
  }
  const files = yield* RepositoryFiles;
  const mods = yield* modDirectories(files.dirname(source.file));
  return sharedTestProject(manifest)({ directory: source.directory, config, mods });
});

/** One project entry of the Vitest config. */
export type VitestProject = NonNullable<NonNullable<UserConfig["test"]>["projects"]>[number];

/** Copies the exclude list into the mutable form Vitest expects. */
const excludeCopy = (exclude: readonly string[] | undefined): { exclude?: string[] } =>
  pipe(
    Option.fromUndefinedOr(exclude),
    Option.match({ onNone: () => ({}), onSome: (patterns) => ({ exclude: [...patterns] }) }),
  );

/**
 * Turns a test project into the entry the Vitest config takes.
 * @internal
 */
export const vitestProjectOf = (project: TestProject): VitestProject => {
  if (Predicate.isString(project)) {
    return project;
  }
  const { name, isolate, exclude } = project.test;
  return {
    extends: project.extends,
    root: project.root,
    test: { name, isolate, ...excludeCopy(exclude) },
  };
};
