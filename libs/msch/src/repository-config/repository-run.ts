import type { collectWorkspaceSettings } from "@r_masseater/msch-checks/build-workspace-settings";
import { listOf, sectionOf } from "@r_masseater/msch-workspace/merge-value";
import { Array as Arr, Effect, Option, Record as Rec, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import { ownSections } from "./composed-config/index.ts";
import { usageIn } from "./presets/index.ts";
import { tasksOf } from "./repository-tasks/index.ts";
import type { TaskOptions } from "./repository-tasks/index.ts";

type WorkspaceSettings = Effect.Success<ReturnType<typeof collectWorkspaceSettings>>;

type Section = ReturnType<typeof sectionOf>;

/**
 * @hime5 msch.repository-run.derived-options
 * @internal
 */
export interface DerivedOptions extends Omit<TaskOptions, "added" | "usage" | "rootTests"> {
  readonly given: UserConfig;
  readonly workspace: WorkspaceSettings;
}

const bringsPlugins = (lint: readonly Section[]): boolean =>
  pipe(
    lint,
    Arr.flatMap((section) => [section, ...pipe(listOf(section["overrides"]), Arr.map(sectionOf))]),
    Arr.some((section) => "jsPlugins" in section || "extends" in section),
  );

/** @hime5 msch.repository-run.cache */
const CACHE = { scripts: true, tasks: true };

/** @internal */
export const runOf = Effect.fn(function* runOf({
  given,
  workspace,
  manifests,
  ...options
}: DerivedOptions) {
  const [lint, run, test] = yield* Effect.all(
    [ownSections(given, "lint"), ownSections(given, "run"), ownSections(given, "test")],
    { concurrency: "unbounded" },
  );
  const projects = [
    ...workspace.testProjects,
    ...pipe(
      test,
      Arr.flatMap((section) => listOf(section["projects"])),
    ),
  ];
  const tasksWith = (added: readonly string[]): ReturnType<typeof tasksOf> =>
    tasksOf({
      ...options,
      workspace,
      added,
      usage: usageIn(given),
      manifests: pipe(
        manifests,
        Option.filter(() => !bringsPlugins(lint)),
      ),
      rootTests: Arr.isReadonlyArrayNonEmpty(projects),
    });
  const built = tasksWith([]);
  const added = pipe(
    run,
    Arr.flatMap((section) => Rec.keys(sectionOf(section["tasks"]))),
    Arr.filter((name) => !Rec.has(built, name)),
    Arr.dedupe,
  );
  const tasks: NonNullable<UserConfig["run"]> = { cache: CACHE, tasks: tasksWith(added) };
  return tasks;
});
