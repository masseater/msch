import { TASK_NAMES } from "@r_masseater/msch-vocabulary";
import { derivationReads } from "@r_masseater/msch-workspace/derive-cargo-inputs";
import type { UserConfig } from "vite-plus";

import { lockedCache } from "#/locked-inputs/index.ts";

type CargoInput = ReturnType<typeof derivationReads>[number];

type AddonTasks = NonNullable<NonNullable<UserConfig["run"]>["tasks"]>;

/** @hime5 msch.addon-tasks.addon-task-options */
export interface AddonTaskOptions {
  readonly directory: string;
  readonly crate: string;
  readonly release?: boolean;
  readonly command: string;
  readonly untrackedEnv?: readonly string[];
}

/** @hime5 msch.addon-tasks.addon-task-source */
interface AddonTaskSource extends Omit<AddonTaskOptions, "directory"> {
  readonly inputs: readonly CargoInput[];
}

/** @hime5 msch.addon-tasks.native-task */
const NATIVE_TASK = "native";

/** @hime5 msch.addon-tasks.native-output */
const NATIVE_OUTPUT = "native/*.node";

/** @hime5 msch.addon-tasks.release-output */
const RELEASE_OUTPUT = "native/release/*.node";

/** @hime5 msch.addon-tasks.addon-locked */
const ADDON_LOCKED = [...lockedCache().input, ...derivationReads()];

const cargoTestCommand = (crate: string, release: boolean): string => {
  if (release) {
    return `cargo nextest run -p ${crate}-core --release --locked --no-tests=pass`;
  }
  return `cargo nextest run -p ${crate}-core --locked --no-tests=pass`;
};

/** @internal */
export const addonTasksOf = ({
  crate,
  inputs,
  release = false,
  command,
  untrackedEnv = [],
}: AddonTaskSource): AddonTasks => ({
  [TASK_NAMES.cargoTest]: {
    command: cargoTestCommand(crate, release),
    cache: { input: [...inputs], output: [], untrackedEnv: [...untrackedEnv] },
  },
  [NATIVE_TASK]: {
    command: `${command} --profile dev`,
    cache: {
      input: [...inputs],
      output: [NATIVE_OUTPUT],
      untrackedEnv: [...untrackedEnv],
    },
  },
  "native:release": {
    command: `${command} --profile release`,
    cache: {
      input: [...inputs],
      output: [RELEASE_OUTPUT],
      untrackedEnv: [...untrackedEnv],
    },
  },
  build: {
    command: "vp pack",
    dependsOn: [NATIVE_TASK, { task: "build", from: "dependencies" }],
    cache: { input: [...ADDON_LOCKED] },
  },
});

/** @hime5 msch.addon-tasks.addon-test */
export const ADDON_TEST = {
  command: "vp test run",
  dependsOn: [NATIVE_TASK, TASK_NAMES.cargoTest],
  cache: { input: [...ADDON_LOCKED] },
} as const satisfies AddonTasks[string];
