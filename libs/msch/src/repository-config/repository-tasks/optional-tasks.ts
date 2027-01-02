import { CARGO_TOML_FILE, TASK_NAMES, USAGE_SPOOL, USAGE_TASK } from "@r_masseater/msch-vocabulary";
import type { derivationReads } from "@r_masseater/msch-workspace/derive-cargo-inputs";
import { Array as Arr, Option, pipe } from "effect";

import { UNTRACKED_ENV } from "#/repository-config/unit-tasks/index.ts";
import type { Tasks } from "#/repository-config/unit-tasks/index.ts";

type CargoInput = ReturnType<typeof derivationReads>[number];

/** @hime5 msch.optional-tasks.cargo-options */
export interface CargoOptions {
  readonly inputs: readonly CargoInput[];
  readonly untested: readonly string[];
}

/** @hime5 msch.optional-tasks.usage-options */
export interface UsageOptions {
  readonly endpoint: string;
}

/** @hime5 msch.optional-tasks.cargo-command */
const CARGO = "cargo fmt --all --check && msch task clippy";

/** @hime5 msch.optional-tasks.metered-tasks */
const METERED_TASKS: readonly string[] = [
  "check",
  "hime5",
  "msch",
  "tree-shaking",
  "y8",
  "wism",
  "fu4",
];

export const cargoTasks = (cargo: Option.Option<CargoOptions>): Tasks =>
  Option.match(cargo, {
    onNone: (): Tasks => ({}),
    onSome: ({ inputs }): Tasks => ({
      cargo: {
        command: CARGO,
        cache: { input: [...inputs], output: [], untrackedEnv: UNTRACKED_ENV },
      },
    }),
  });

const cargoTestOf = (directory: string): string =>
  `cargo nextest run --manifest-path ${directory}/${CARGO_TOML_FILE} --locked --no-tests=pass`;

export const cargoTestTasks = (cargo: Option.Option<CargoOptions>): Tasks =>
  pipe(
    cargo,
    Option.filter(({ untested }) => Arr.isReadonlyArrayNonEmpty(untested)),
    Option.match({
      onNone: (): Tasks => ({}),
      onSome: ({ inputs, untested }): Tasks => ({
        [TASK_NAMES.cargoTest]: {
          command: pipe(untested, Arr.map(cargoTestOf)),
          cache: { input: [...inputs], output: [], untrackedEnv: UNTRACKED_ENV },
        },
      }),
    }),
  );

const meteredCommand = (command: string): string =>
  `USAGE_METER_SPOOL="$PWD/${USAGE_SPOOL}" ${command}`;

export const commandOf =
  (usage: Option.Option<UsageOptions>) =>
  (command: string): string =>
    Option.match(usage, { onNone: () => command, onSome: () => meteredCommand(command) });

export const usageTasks = (usage: Option.Option<UsageOptions>): Tasks =>
  Option.match(usage, {
    onNone: (): Tasks => ({}),
    onSome: ({ endpoint }): Tasks => ({
      [USAGE_TASK]: {
        command: `msch task usage --endpoint ${endpoint}`,
        dependsOn: [...METERED_TASKS],
        cache: false,
      },
    }),
  });
