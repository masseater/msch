import { cargoInputs } from "@r_masseater/msch-workspace/derive-cargo-inputs";
import { Effect } from "effect";
import type { UserConfig } from "vite-plus";

import { ADDON_TEST, addonTasksOf } from "./addon-tasks-of.ts";
import type { AddonTaskOptions } from "./addon-tasks-of.ts";

type AddonTasks = NonNullable<NonNullable<UserConfig["run"]>["tasks"]>;

export const addonTest = (): typeof ADDON_TEST => ADDON_TEST;

export const addonTasks = ({ directory, ...source }: AddonTaskOptions): Promise<AddonTasks> =>
  Effect.runPromise(
    Effect.promise(() => cargoInputs({ directory })).pipe(
      Effect.map((inputs) => addonTasksOf({ ...source, inputs })),
    ),
  );
