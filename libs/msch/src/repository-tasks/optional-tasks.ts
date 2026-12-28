import { USAGE_SPOOL, USAGE_TASK } from "@r_masseater/msch-vocabulary";
import type { derivationReads } from "@r_masseater/msch-workspace/derive-cargo-inputs";
import { Option } from "effect";

import { UNTRACKED_ENV } from "#/unit-tasks/index.ts";
import type { Tasks } from "#/unit-tasks/index.ts";

type CargoInput = ReturnType<typeof derivationReads>[number];

/** @hime5 msch.optional-tasks.cargo-inputs */
export type CargoInputs = readonly CargoInput[];

/** @hime5 msch.optional-tasks.usage-options */
export interface UsageOptions {
  readonly endpoint: string;
}

/** @hime5 msch.optional-tasks.cargo-command */
const CARGO =
  "cargo fmt --all --check && CARGO_BUILD_WARNINGS=deny cargo clippy --workspace --all-targets --locked";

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

export const cargoTasks = (cargo: Option.Option<CargoInputs>): Tasks =>
  Option.match(cargo, {
    onNone: (): Tasks => ({}),
    onSome: (inputs): Tasks => ({
      cargo: {
        command: CARGO,
        cache: { input: [...inputs], output: [], untrackedEnv: UNTRACKED_ENV },
      },
    }),
  });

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
