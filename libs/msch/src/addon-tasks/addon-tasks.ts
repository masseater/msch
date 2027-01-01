import { cargoInputs, crateNames } from "@r_masseater/msch-workspace/derive-cargo-inputs";
import { nodeRepositoryFiles } from "@r_masseater/repo-kit/node-repository-files";
import type { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, flow } from "effect";
import type { UserConfig } from "vite-plus";

import { ADDON_TEST, addonTasksOf } from "./addon-tasks-of.ts";
import type { AddonTaskOptions } from "./addon-tasks-of.ts";

type AddonTasks = NonNullable<NonNullable<UserConfig["run"]>["tasks"]>;

export const addonTest = (): typeof ADDON_TEST => ADDON_TEST;

const derivedTasks = ({
  directory,
  ...source
}: AddonTaskOptions): Effect.Effect<AddonTasks, never, RepositoryFiles> =>
  Effect.all(
    { crates: crateNames(directory), inputs: cargoInputs({ directory }) },
    { concurrency: "unbounded" },
  ).pipe(Effect.map((derived) => addonTasksOf({ ...source, ...derived })));

export const addonTasks = flow(
  derivedTasks,
  Effect.provide(nodeRepositoryFiles),
  Effect.runPromise,
);
