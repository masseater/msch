import { Effect } from "effect";
import type { UserConfig } from "vite-plus";

import { DERIVATION_READS, cargoInputs } from "#/features/derive-cargo-inputs/index.ts";
import type { CargoInput } from "#/features/derive-cargo-inputs/index.ts";
import { LOCKED } from "#/shared/lib/locked-inputs.ts";

export type AddonTasks = NonNullable<NonNullable<UserConfig["run"]>["tasks"]>;

export interface AddonTaskOptions {
  readonly directory: string;
  readonly crate: string;
  readonly release?: boolean;
  readonly command: string;
  readonly untrackedEnv?: readonly string[];
}

/** @internal */
export interface AddonTaskSource extends Omit<AddonTaskOptions, "directory"> {
  readonly inputs: readonly CargoInput[];
}

/** @hime5 msch.addon-tasks.native-output Glob of the debug native binaries the native task produces and caches. */
const NATIVE_OUTPUT = "native/*.node";

/** @hime5 msch.addon-tasks.release-output Glob of the release native binaries the native:release task produces and caches. */
const RELEASE_OUTPUT = "native/release/*.node";

/** @hime5 msch.addon-tasks.manifest Workspace manifest added to native build inputs, since its contents affect the addon build. */
const MANIFEST = "package.json";

/** @hime5 msch.addon-tasks.addon-locked Cache inputs for addon build and test tasks: the lockfile inputs plus the files Cargo input derivation reads. */
const ADDON_LOCKED = [...LOCKED.input, ...DERIVATION_READS];

const cargoTestCommand = (crate: string, release: boolean): string => {
  if (release) {
    return `cargo test -p ${crate}-core --release --locked`;
  }
  return `cargo test -p ${crate}-core --locked`;
};

/** @internal */
export const addonTasksOf = ({
  crate,
  inputs,
  release = false,
  command,
  untrackedEnv = [],
}: AddonTaskSource): AddonTasks => ({
  "cargo-test": {
    command: cargoTestCommand(crate, release),
    cache: { input: [...inputs], output: [], untrackedEnv: [...untrackedEnv] },
  },
  native: {
    command: `${command} --profile dev`,
    cache: {
      input: [...inputs, MANIFEST],
      output: [NATIVE_OUTPUT],
      untrackedEnv: [...untrackedEnv],
    },
  },
  "native:release": {
    command: `${command} --profile release`,
    cache: {
      input: [...inputs, MANIFEST],
      output: [RELEASE_OUTPUT],
      untrackedEnv: [...untrackedEnv],
    },
  },
  build: {
    command: "vp pack",
    dependsOn: ["native", { task: "build", from: "dependencies" }],
    cache: { input: [...ADDON_LOCKED] },
  },
});

/** @hime5 msch.addon-tasks.addon-test Test task of an addon workspace, which runs Vitest after building the addon and running its Rust tests. */
export const ADDON_TEST = {
  command: "vp test run",
  dependsOn: ["native", "cargo-test"],
  cache: { input: [...ADDON_LOCKED] },
} as const satisfies AddonTasks[string];

export const addonTasks = ({ directory, ...source }: AddonTaskOptions): Promise<AddonTasks> =>
  Effect.runPromise(
    Effect.promise(() => cargoInputs({ directory })).pipe(
      Effect.map((inputs) => addonTasksOf({ ...source, inputs })),
    ),
  );
