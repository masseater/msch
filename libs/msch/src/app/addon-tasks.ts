import { Effect } from "effect";
import type { UserConfig } from "vite-plus";

import { DERIVATION_READS, cargoInputs } from "#/features/derive-cargo-inputs/index.ts";
import type { CargoInput } from "#/features/derive-cargo-inputs/index.ts";
import { LOCKED } from "#/shared/lib/locked-inputs.ts";

/** Vite+ task table that a native addon workspace adds to its run tasks. */
export type AddonTasks = NonNullable<NonNullable<UserConfig["run"]>["tasks"]>;

/**
 * Settings for the tasks of a Rust native addon: its directory, crate, build command, profile and
 * untracked environment variables.
 */
export interface AddonTaskOptions {
  readonly directory: string;
  readonly crate: string;
  readonly release?: boolean;
  readonly command: string;
  readonly untrackedEnv?: readonly string[];
}

/**
 * Addon task settings with the Cargo inputs already derived from the crate directory.
 * @internal
 */
export interface AddonTaskSource extends Omit<AddonTaskOptions, "directory"> {
  readonly inputs: readonly CargoInput[];
}

/**
 * Glob of the debug native binaries the native task produces and caches.
 * @hime5 msch.addon-tasks.native-output
 */
const NATIVE_OUTPUT = "native/*.node";

/**
 * Glob of the release native binaries the native:release task produces and caches.
 * @hime5 msch.addon-tasks.release-output
 */
const RELEASE_OUTPUT = "native/release/*.node";

/**
 * Workspace manifest added to native build inputs, since its contents affect the addon build.
 * @hime5 msch.addon-tasks.manifest
 */
const MANIFEST = "package.json";

/**
 * Cache inputs for addon build and test tasks: the lockfile inputs plus the files Cargo input
 * derivation reads.
 * @hime5 msch.addon-tasks.addon-locked
 */
const ADDON_LOCKED = [...LOCKED.input, ...DERIVATION_READS];

/** Builds the cargo test command for the addon's core crate, in release mode when requested. */
const cargoTestCommand = (crate: string, release: boolean): string => {
  if (release) {
    return `cargo test -p ${crate}-core --release --locked`;
  }
  return `cargo test -p ${crate}-core --locked`;
};

/**
 * Builds the cargo-test, native, native:release and build tasks of an addon from already derived
 * Cargo inputs.
 * @internal
 */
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

/**
 * Test task of an addon workspace, which runs Vitest after building the addon and running its Rust
 * tests.
 * @hime5 msch.addon-tasks.addon-test
 */
export const ADDON_TEST = {
  command: "vp test run",
  dependsOn: ["native", "cargo-test"],
  cache: { input: [...ADDON_LOCKED] },
} as const satisfies AddonTasks[string];

/** Derives the Cargo inputs of an addon directory and returns the tasks that build and test it. */
export const addonTasks = ({ directory, ...source }: AddonTaskOptions): Promise<AddonTasks> =>
  Effect.runPromise(
    Effect.promise(() => cargoInputs({ directory })).pipe(
      Effect.map((inputs) => addonTasksOf({ ...source, inputs })),
    ),
  );
