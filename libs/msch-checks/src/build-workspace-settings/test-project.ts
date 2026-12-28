import type { optionalPeerNames } from "@r_masseater/kestrion";
import { literalSettings, modDirectories } from "@r_masseater/msch-workspace/workspace";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";
import type { TestProjectInlineConfiguration } from "vite-plus";

type WorkspaceSource = Parameters<typeof literalSettings>[0]["source"];

type PackageJson = Parameters<typeof optionalPeerNames>[0];

/** @hime5 msch.test-project.isolation-path */
const TEST_ISOLATION: readonly [string, string] = ["test", "isolate"];

/** @hime5 msch-checks.workspace-settings.test-project */
export interface TestProject {
  readonly extends: string | false;
  readonly root: string;
  readonly test: {
    readonly name: string;
    readonly isolate: boolean;
    readonly exclude?: readonly string[];
  };
}

/** @hime5 msch.test-project.project-place */
export interface ProjectPlace {
  readonly directory: string;
  readonly config: string | false;
  readonly mods: readonly string[];
  readonly isolate: boolean;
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

export const testProjectAt =
  (manifest: Option.Option<PackageJson>) =>
  ({ directory, config, mods, isolate }: ProjectPlace): TestProject => ({
    extends: config,
    root: directory,
    test: {
      name: pipe(
        manifest,
        Option.flatMap(({ name }) => Option.fromUndefinedOr(name)),
        Option.getOrElse(() => directory),
      ),
      isolate,
      ...excludeOf(mods),
    },
  });

/** @hime5 msch.test-project.vitest-config-file */
const VITEST_CONFIG_FILE = "vitest.config.ts";

export const vitestConfigIn = Effect.fn(function* vitestConfigIn(root: string, directory: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, directory, VITEST_CONFIG_FILE));
  return pipe(
    text,
    Option.map(() => `${directory}/${VITEST_CONFIG_FILE}`),
  );
});

export const testProjectOf = Effect.fn(function* testProjectOf(
  source: WorkspaceSource,
  config: string,
  manifest: Option.Option<PackageJson>,
) {
  const isolated = yield* literalSettings({
    source,
    path: TEST_ISOLATION,
    decode: Schema.decodeUnknownEffect(Schema.Boolean),
  });
  const files = yield* RepositoryFiles;
  const workspace = files.dirname(source.file);
  const mods = yield* modDirectories(workspace);
  const vitestConfig = yield* files.readFile(files.join(workspace, VITEST_CONFIG_FILE));
  return testProjectAt(manifest)({
    directory: source.directory,
    config: Option.match(vitestConfig, {
      onNone: () => config,
      onSome: () => `${source.directory}/${VITEST_CONFIG_FILE}`,
    }),
    mods,
    isolate: Option.getOrElse(isolated, () => false),
  });
});

/** @hime5 msch.test-project.vitest-project */
export type VitestProject = TestProjectInlineConfiguration;

const excludeCopy = (exclude: readonly string[] | undefined): { exclude?: string[] } =>
  pipe(
    Option.fromUndefinedOr(exclude),
    Option.match({ onNone: () => ({}), onSome: (patterns) => ({ exclude: [...patterns] }) }),
  );

/** @internal */
export const vitestProjectOf = (project: TestProject): VitestProject => {
  const { name, isolate, exclude } = project.test;
  return {
    extends: project.extends,
    root: project.root,
    test: { name, isolate, ...excludeCopy(exclude) },
  };
};
