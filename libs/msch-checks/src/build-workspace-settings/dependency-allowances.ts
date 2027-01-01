import { DEPENDENCY_SECTION, VITE_CONFIG_FILE } from "@r_masseater/glossary";
import { INSTRUMENTATION, requiredStack } from "@r_masseater/msch-vocabulary";
import { literalSettings, programOf, usedFrom } from "@r_masseater/msch-workspace/workspace";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema } from "effect";

type WorkspaceSource = Parameters<typeof literalSettings>[0]["source"];

/** @hime5 msch.dependency-allowances.sets */
const DEPENDENCY_SETS: Readonly<Record<string, readonly string[]>> = {
  instrumentation: requiredStack[INSTRUMENTATION] ?? [],
};

/** @internal */
export const dependencySet = (name: string): readonly string[] => DEPENDENCY_SETS[name] ?? [];

/** @hime5 msch.dependency-allowances.dependency-allowance */
export interface DependencyAllowance {
  readonly workspaces: readonly string[];
  readonly dependencies: readonly string[];
}

/** @hime5 msch.workspace-settings.dependency-allowances */
export type DependencyAllowances = Readonly<Record<string, DependencyAllowance>>;

/** @hime5 msch.dependency-allowances.dev-path */
export const MSCH_DEV_DEPENDENCIES: readonly [string, string] = [
  "msch",
  DEPENDENCY_SECTION.devDependencies,
];

/** @hime5 msch.dependency-allowances.runtime-path */
export const MSCH_DEPENDENCIES: readonly [string, string] = [
  "msch",
  DEPENDENCY_SECTION.dependencies,
];

/** @hime5 msch.dependency-allowances.names */
const Names = Schema.String.pipe(Schema.Array, Schema.optional);

/** @hime5 msch.dependency-allowances.dependency-settings */
const DependencySettings = Schema.Struct({ use: Names, dependencies: Names });

/** @hime5 msch.dependency-allowances.workspace-dependency-allowances */
const WorkspaceDependencyAllowances = Schema.Record(Schema.String, DependencySettings);

const allowanceOf = Effect.fn(function* allowanceOf(
  source: WorkspaceSource,
  [reason, allowance]: readonly [string, typeof DependencySettings.Type],
) {
  const sets = yield* usedFrom(source.file, DEPENDENCY_SETS, allowance.use ?? []);
  const dependencies = [...Arr.flatten(sets), ...(allowance.dependencies ?? [])];
  return [
    `${source.directory}: ${reason}`,
    { workspaces: [source.directory], dependencies },
  ] as const;
});

export const allowancesOf = Effect.fn(function* allowancesOf(
  source: WorkspaceSource,
  path: readonly [string, string],
) {
  const settings = yield* literalSettings({
    source,
    path,
    decode: Schema.decodeUnknownEffect(WorkspaceDependencyAllowances),
  });
  const allowed = settings.pipe(
    Option.getOrElse(() => ({})),
    Rec.toEntries,
  );
  const entries = yield* Effect.forEach(allowed, (entry) => allowanceOf(source, entry), {
    concurrency: 1,
  });
  return Rec.fromEntries(entries);
});

/** @hime5 msch.dependency-allowances.root-directory */
const ROOT_DIRECTORY = ".";

export const rootAllowances = Effect.fn(function* rootAllowances(root: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, VITE_CONFIG_FILE);
  const text = yield* files.readFile(file);
  if (Option.isNone(text)) {
    return { devDependencies: {}, dependencies: {} };
  }
  const program = yield* programOf(file, text.value);
  const source = { file, directory: ROOT_DIRECTORY, program };
  return {
    devDependencies: yield* allowancesOf(source, MSCH_DEV_DEPENDENCIES),
    dependencies: yield* allowancesOf(source, MSCH_DEPENDENCIES),
  };
});
