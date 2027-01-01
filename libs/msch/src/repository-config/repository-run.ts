import type { collectWorkspaceSettings } from "@r_masseater/msch-checks/build-workspace-settings";
import { projectsOf } from "@r_masseater/msch-checks/test-projects";
import { Array as Arr, Option, Record as Rec, pipe } from "effect";
import type { Effect } from "effect";
import type { UserConfig } from "vite-plus";

import { tasksOf } from "#/repository-tasks/index.ts";
import type { TaskOptions } from "#/repository-tasks/index.ts";
import type { Tasks } from "#/unit-tasks/index.ts";

type WorkspaceSettings = Effect.Success<ReturnType<typeof collectWorkspaceSettings>>;

/**
 * @hime5 msch.repository-run.derived-options
 * @internal
 */
export interface DerivedOptions extends Omit<TaskOptions, "added" | "usage" | "rootTests"> {
  readonly given: UserConfig;
  readonly workspace: WorkspaceSettings;
  readonly zizmorOnline?: boolean;
}

/** @internal */
export const runTasksOf = ({ run }: UserConfig): Tasks =>
  pipe(
    Option.fromUndefinedOr(run),
    Option.flatMap(({ tasks }) => Option.fromUndefinedOr(tasks)),
    Option.getOrElse((): Tasks => ({})),
  );

const usageOf = ({ msch }: UserConfig): TaskOptions["usage"] =>
  pipe(
    Option.fromUndefinedOr(msch),
    Option.flatMap(({ usage }) => Option.fromUndefinedOr(usage)),
  );

const bringsPlugins = ({ lint = {} }: UserConfig): boolean =>
  pipe(
    [lint, ...(lint.overrides ?? [])],
    Arr.some((section) => "jsPlugins" in section || "extends" in section),
  );

/** @hime5 msch.repository-run.cache */
const CACHE = { scripts: true, tasks: true };

/** @internal */
export const runOf = ({
  given,
  workspace,
  manifests,
  ...options
}: DerivedOptions): NonNullable<UserConfig["run"]> => {
  const judgedManifests = pipe(
    manifests,
    Option.filter(() => !bringsPlugins(given)),
  );
  const projects = [...workspace.testProjects, ...projectsOf(given)];
  const tasksWith = (added: readonly string[]): Tasks =>
    tasksOf({
      ...options,
      workspace,
      added,
      usage: usageOf(given),
      manifests: judgedManifests,
      rootTests: Arr.isReadonlyArrayNonEmpty(projects),
    });
  const built = tasksWith([]);
  const added = pipe(
    Rec.keys(runTasksOf(given)),
    Arr.filter((name) => !Rec.has(built, name)),
  );
  return { cache: CACHE, tasks: tasksWith(added) };
};
