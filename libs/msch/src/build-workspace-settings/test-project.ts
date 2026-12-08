import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, Schema, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import { literalSettings, modDirectories } from "#/workspace/index.ts";
import type { WorkspaceSource } from "#/workspace/index.ts";

/** @hime5 msch.test-project.test-isolation */
const TEST_ISOLATION = ["test", "isolate"] as const;

/** @hime5 msch.test-project.shared-test-project */
export interface SharedTestProject {
  readonly extends: string | false;
  readonly root: string;
  readonly test: {
    readonly name: string;
    readonly isolate: false;
    readonly exclude?: readonly string[];
  };
}

/** @hime5 msch.test-project.test-project */
export type TestProject = string | SharedTestProject;

/** @hime5 msch.test-project.project-place */
export interface ProjectPlace {
  readonly directory: string;
  readonly config: string | false;
  readonly mods: readonly string[];
}

/** @hime5 msch.test-project.default-exclude */
const DEFAULT_EXCLUDE = ["**/node_modules/**", "**/.git/**"];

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

/** @hime5 msch.test-project.vitest-project */
export type VitestProject = NonNullable<NonNullable<UserConfig["test"]>["projects"]>[number];

const excludeCopy = (exclude: readonly string[] | undefined): { exclude?: string[] } =>
  pipe(
    Option.fromUndefinedOr(exclude),
    Option.match({ onNone: () => ({}), onSome: (patterns) => ({ exclude: [...patterns] }) }),
  );

/** @internal */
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
