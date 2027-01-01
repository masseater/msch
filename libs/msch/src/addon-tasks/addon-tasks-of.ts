import { TASK_NAMES } from "@r_masseater/msch-vocabulary";
import { derivationReads } from "@r_masseater/msch-workspace/derive-cargo-inputs";
import { Array as Arr, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import { lockedCache } from "#/locked-inputs/index.ts";

type CargoInput = ReturnType<typeof derivationReads>[number];

type AddonTasks = NonNullable<NonNullable<UserConfig["run"]>["tasks"]>;

/** @hime5 msch.addon-tasks.addon-task-options */
export interface AddonTaskOptions {
  readonly directory: string;
  readonly release?: boolean;
  readonly command: string;
  readonly untrackedEnv?: readonly string[];
}

/** @hime5 msch.addon-tasks.addon-task-source */
interface AddonTaskSource extends Omit<AddonTaskOptions, "directory"> {
  readonly crates: readonly string[];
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

/** @hime5 msch.addon-tasks.every-crate */
const EVERY_CRATE = "--workspace";

const crateFlags = (crates: readonly string[]): string => {
  if (Arr.isReadonlyArrayEmpty(crates)) {
    return EVERY_CRATE;
  }
  return pipe(
    crates,
    Arr.map((crate) => `-p ${crate}`),
    Arr.join(" "),
  );
};

const cargoTestCommand = (crates: readonly string[], release: boolean): string => {
  const command = `cargo nextest run ${crateFlags(crates)}`;
  if (release) {
    return `${command} --release --locked --no-tests=pass`;
  }
  return `${command} --locked --no-tests=pass`;
};

/** @internal */
export const addonTasksOf = ({
  crates,
  inputs,
  release = false,
  command,
  untrackedEnv = [],
}: AddonTaskSource): AddonTasks => ({
  [TASK_NAMES.cargoTest]: {
    command: cargoTestCommand(crates, release),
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
