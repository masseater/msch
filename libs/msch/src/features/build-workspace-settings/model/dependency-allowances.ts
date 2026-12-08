import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema } from "effect";

import { INSTRUMENTATION, requiredStack } from "#/shared/config/index.ts";
import { literalSettings, programOf, usedFrom } from "#/shared/workspace/index.ts";
import type { WorkspaceSource } from "#/shared/workspace/index.ts";

/** @hime5 msch.dependency-allowances.sets Named sets of dependencies that an allowance may use instead of listing them. */
const DEPENDENCY_SETS: Readonly<Record<string, readonly string[]>> = {
  instrumentation: requiredStack[INSTRUMENTATION] ?? [],
};

export interface DependencyAllowance {
  readonly workspaces: readonly string[];
  readonly dependencies: readonly string[];
}

export type DependencyAllowances = Readonly<Record<string, DependencyAllowance>>;

/** @hime5 msch.dependency-allowances.dev-path Path of the dev dependency allowances in a vite config. */
export const MSCH_DEV_DEPENDENCIES = ["msch", "devDependencies"] as const;

/** @hime5 msch.dependency-allowances.runtime-path Path of the runtime dependency allowances in a vite config. */
export const MSCH_DEPENDENCIES = ["msch", "dependencies"] as const;

const Names = Schema.String.pipe(Schema.Array, Schema.optional);

const DependencySettings = Schema.Struct({ use: Names, dependencies: Names });

const WorkspaceDependencyAllowances = Schema.Record(Schema.String, DependencySettings);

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

/** @hime5 msch.dependency-allowances.root-directory Directory of the root workspace relative to the repository. */
const ROOT_DIRECTORY = ".";

/** @hime5 msch.dependency-allowances.config-file Config file of the root workspace. */
const CONFIG_FILE = "vite.config.ts";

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
