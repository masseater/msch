import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema } from "effect";

import { INSTRUMENTATION, requiredStack } from "#/shared/config/index.ts";
import { literalSettings, programOf, usedFrom } from "#/shared/workspace/index.ts";
import type { WorkspaceSource } from "#/shared/workspace/index.ts";

/**
 * Named sets of dependencies that an allowance may use instead of listing them.
 * @hime5 msch.dependency-allowances.sets
 */
const DEPENDENCY_SETS: Readonly<Record<string, readonly string[]>> = {
  instrumentation: requiredStack[INSTRUMENTATION] ?? [],
};

/** Dependencies that the named workspaces may declare for one stated reason. */
export interface DependencyAllowance {
  readonly workspaces: readonly string[];
  readonly dependencies: readonly string[];
}

/** Dependency allowances keyed by the reason given for them. */
export type DependencyAllowances = Readonly<Record<string, DependencyAllowance>>;

/**
 * Path of the dev dependency allowances in a vite config.
 * @hime5 msch.dependency-allowances.dev-path
 */
export const MSCH_DEV_DEPENDENCIES = ["msch", "devDependencies"] as const;

/**
 * Path of the runtime dependency allowances in a vite config.
 * @hime5 msch.dependency-allowances.runtime-path
 */
export const MSCH_DEPENDENCIES = ["msch", "dependencies"] as const;

/** Optional list of names in an allowance. */
const Names = Schema.String.pipe(Schema.Array, Schema.optional);

/** One allowance as written in a config: the sets it uses and the dependencies it adds. */
const DependencySettings = Schema.Struct({ use: Names, dependencies: Names });

/** Allowances of one workspace keyed by their reason. */
const WorkspaceDependencyAllowances = Schema.Record(Schema.String, DependencySettings);

/** Expands one allowance into the dependencies it allows, failing on an unknown set. */
const allowanceOf = Effect.fn("allowanceOf")(function* allowanceOf(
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

/** Reads the allowances under a path of a workspace config, scoped to that workspace. */
export const allowancesOf = Effect.fn("allowancesOf")(function* allowancesOf(
  source: WorkspaceSource,
  path: typeof MSCH_DEV_DEPENDENCIES | typeof MSCH_DEPENDENCIES,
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

/**
 * Directory of the root workspace relative to the repository.
 * @hime5 msch.dependency-allowances.root-directory
 */
const ROOT_DIRECTORY = ".";

/**
 * Config file of the root workspace.
 * @hime5 msch.dependency-allowances.config-file
 */
const CONFIG_FILE = "vite.config.ts";

/** Reads the dependency allowances declared in the root config, empty when it has none. */
export const rootAllowances = Effect.fn("rootAllowances")(function* rootAllowances(root: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, CONFIG_FILE);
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
