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

const NATIVE_OUTPUT = "native/*.node";
const MANIFEST = "package.json";
const ADDON_LOCKED = [...LOCKED.input, ...DERIVATION_READS];

const cargoTestCommand = (crate: string, release: boolean): string => {
  if (release) {
    return `cargo test -p ${crate}-core --release --locked`;
  }
  return `cargo test -p ${crate}-core --locked`;
};

const cargoCheckCommand = (crate: string): string => {
  const crates = `-p ${crate}-core -p ${crate}-node`;
  return `cargo fmt ${crates} --check && cargo clippy ${crates} --all-targets --locked -- -D warnings`;
};

/** @internal */
export const addonTasksOf = ({
  crate,
  inputs,
  release = false,
  command,
  untrackedEnv = [],
}: AddonTaskSource): AddonTasks => ({
  cargo: {
    command: cargoCheckCommand(crate),
    cache: { input: [...inputs], output: [], untrackedEnv: [...untrackedEnv] },
  },
  "cargo-test": {
    command: cargoTestCommand(crate, release),
    cache: { input: [...inputs], output: [], untrackedEnv: [...untrackedEnv] },
  },
  native: {
    command,
    cache: {
      input: [...inputs, MANIFEST],
      output: [NATIVE_OUTPUT],
      untrackedEnv: [...untrackedEnv],
    },
  },
  build: {
    command: "vp pack",
    dependsOn: ["native", { task: "build", from: "dependencies" }],
    cache: { input: [...ADDON_LOCKED] },
  },
});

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
