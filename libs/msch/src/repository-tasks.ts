import { Array as Arr, Option, Record as Rec, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import type { WorkspaceSettings } from "#/build-workspace-settings/index.ts";
import { USAGE_SPOOL } from "#/config/index.ts";
import type { derivationReads } from "#/derive-cargo-inputs/index.ts";
import type { UnitPaths } from "#/run-changed/index.ts";
import { ENTRIES_DIRECTORY, TASK_NAMES } from "#/workspace/index.ts";

import { dailyCommandOf } from "./daily-command.ts";
import { TOOL_COMMANDS } from "./tool-commands.ts";
import {
  CHECK,
  ENTRIES_TASK,
  SKILL_LINKS,
  UNTRACKED_ENV,
  readsBuiltOutputs,
  unitTasksOf,
} from "./unit-tasks.ts";
import type { CompatUnits, PackageUnit, Task, TaskInputs, Tasks } from "./unit-tasks.ts";

type CargoInput = ReturnType<typeof derivationReads>[number];

/** @hime5 msch.repository-tasks.usage-options */
export interface UsageOptions {
  readonly endpoint: string;
}

/** @hime5 msch.repository-tasks.task-options */
export interface TaskOptions {
  readonly workspace: WorkspaceSettings;
  readonly added: readonly string[];
  readonly usage: Option.Option<UsageOptions>;
  readonly cargo: Option.Option<CargoInputs>;
  readonly units: readonly UnitPaths[];
  readonly compat: CompatUnits;
  readonly treeShaking: readonly PackageUnit[];
  readonly workflows: boolean;
  readonly rootTests: boolean;
}

/** @hime5 msch.repository-tasks.cargo-inputs */
export type CargoInputs = readonly CargoInput[];

/** @hime5 msch.repository-tasks.not-inputs */
const NOT_INPUTS = [
  "!node_modules/.pnpm-store",
  "!node_modules/.pnpm-store/**",
  "!node_modules/.tmp",
  "!node_modules/.tmp/**",
  "!target/**",
  "!node_modules/.vitest-cache/**",
  "!node_modules/.cache/**",
  "!**/node_modules/.cache/**",
  `!${USAGE_SPOOL}`,
  `!${USAGE_SPOOL}/**`,
];

/** @hime5 msch.repository-tasks.lint-task-exclusions */
const LINT_TASK_EXCLUSIONS = ["!.git/**", ...SKILL_LINKS] as const;

/** @hime5 msch.repository-tasks.msch-command */
const MSCH = "msch";

/** @hime5 msch.repository-tasks.audit-files */
const AUDIT_FILES = ["package.json", "pnpm-workspace.yaml", "pnpm-lock.yaml", ".npmrc"];

/** @hime5 msch.repository-tasks.audit-command */
const AUDIT = Arr.join(
  [
    'copy="$(mktemp -d)"',
    `trap 'rm -rf "$copy"' EXIT`,
    `for file in ${Arr.join(AUDIT_FILES, " ")}; do if [ -f "$file" ]; then cp "$file" "$copy/"; fi; done`,
    '(cd "$copy" && vp pm audit --fix >/dev/null) || exit',
    `added="$(diff pnpm-workspace.yaml "$copy/pnpm-workspace.yaml" | sed -n '/^> /{s/^> //;/ # exit: /!s/$/ # exit: unused/;p;}')"`,
    'if [ -z "$added" ]; then exit 0; fi',
    `printf '%s\\n' "vp pm audit --fix found vulnerable versions. First update them within their ranges with vp update -r --no-save <package>... -- --depth Infinity. For each one still reported by vp pm audit, add its line to overrides in pnpm-workspace.yaml and run vp install:" "$added" >&2`,
    "exit 1",
  ],
  "; ",
);

/** @hime5 msch.repository-tasks.test-command */
const TEST = "msch changed -- vp test run --passWithNoTests";

/** @hime5 msch.repository-tasks.cargo-command */
const CARGO =
  "cargo fmt --all --check && CARGO_BUILD_WARNINGS=deny cargo clippy --workspace --all-targets --locked";

const cargoTasks = (cargo: Option.Option<CargoInputs>): Tasks =>
  Option.match(cargo, {
    onNone: (): Tasks => ({}),
    onSome: (inputs): Tasks => ({
      cargo: {
        command: CARGO,
        cache: { input: [...inputs], output: [], untrackedEnv: UNTRACKED_ENV },
      },
    }),
  });

/** @hime5 msch.repository-tasks.verify-commands */
export const MSCH_VERIFY_COMMANDS = {
  check: CHECK,
  msch: MSCH,
  audit: AUDIT,
  deprecations: "vp pm audit -- deprecations",
  published: "msch published",
  ...TOOL_COMMANDS,
} as const;

export const CI_TASKS = [TASK_NAMES.verify, TASK_NAMES.test] as const;

/** @hime5 msch.repository-tasks.usage-task */
const USAGE_TASK = "usage";

/** @hime5 msch.repository-tasks.metered-tasks */
const METERED_TASKS = ["check", "hime5", "msch", "tree-shaking", "y8", "wism", "fu4"] as const;

export const meteredCommand = (command: string): string =>
  `USAGE_METER_SPOOL="$PWD/${USAGE_SPOOL}" ${command}`;

const usageCommandOf = ({ endpoint }: UsageOptions): string => `msch usage --endpoint ${endpoint}`;

const commandOf =
  (usage: Option.Option<UsageOptions>) =>
  (command: string): string =>
    Option.match(usage, { onNone: () => command, onSome: () => meteredCommand(command) });

const usageTasks = (usage: Option.Option<UsageOptions>): Tasks =>
  Option.match(usage, {
    onNone: (): Tasks => ({}),
    onSome: (options): Tasks => ({
      [USAGE_TASK]: {
        command: usageCommandOf(options),
        dependsOn: [...METERED_TASKS],
        cache: false,
      },
    }),
  });

const lintTaskOf = (
  command: string,
  dependsOn: readonly string[],
  inputs: Readonly<TaskInputs>,
): Task => ({
  command,
  dependsOn: [...dependsOn],
  cache: {
    input: [...inputs, ...LINT_TASK_EXCLUSIONS],
    output: [],
    untrackedEnv: UNTRACKED_ENV,
  },
});

const workflowTaskOf = (
  { workflows, workspace }: Pick<TaskOptions, "workflows" | "workspace">,
  run: (command: string) => string,
  inputs: Readonly<TaskInputs>,
): Task => {
  if (workflows) {
    return lintTaskOf(run(TOOL_COMMANDS.fu4), workspace.tasks.native, inputs);
  }
  return { command: [] };
};

/** @hime5 msch.repository-tasks.check-options */
interface CheckOptions {
  readonly run: (command: string) => string;
  readonly native: readonly string[];
  readonly inputs: Readonly<TaskInputs>;
}

const ownChecksOf = ({ run, native, inputs }: CheckOptions): Tasks => ({
  msch: lintTaskOf(run(MSCH), native, inputs),
  audit: { command: AUDIT, cache: false },
  deprecations: { command: MSCH_VERIFY_COMMANDS.deprecations, cache: false },
  published: { command: MSCH_VERIFY_COMMANDS.published, cache: false },
});

const toolChecksOf = ({ run, native, inputs }: CheckOptions): Tasks => ({
  y8: lintTaskOf(run(TOOL_COMMANDS.y8), native, inputs),
  wism: lintTaskOf(run(TOOL_COMMANDS.wism), native, inputs),
  hime5: lintTaskOf(run(TOOL_COMMANDS.hime5), native, inputs),
  h56m: lintTaskOf(TOOL_COMMANDS.h56m, native, inputs),
  dependencyRules: lintTaskOf(TOOL_COMMANDS.dependencyRules, native, inputs),
  textlint: lintTaskOf(TOOL_COMMANDS.textlint, native, inputs),
  fallow: lintTaskOf(TOOL_COMMANDS.fallow, native, inputs),
  commitlint: { command: TOOL_COMMANDS.commitlint, dependsOn: [...native], cache: false },
});

const attwTaskOf = (
  { workspaces }: CompatUnits,
  { native, inputs }: Pick<CheckOptions, "native" | "inputs">,
): Task => {
  if (Arr.isReadonlyArrayNonEmpty(workspaces)) {
    const builds = pipe(
      workspaces,
      Arr.flatMap((workspace) => workspace.builds),
    );
    return lintTaskOf(
      TOOL_COMMANDS.attw,
      Arr.dedupe([...native, ...builds]),
      readsBuiltOutputs(inputs),
    );
  }
  return { command: [] };
};

/** @internal */
export const testTaskOf = (
  rootTests: boolean,
  native: readonly string[],
  inputs: Readonly<TaskInputs>,
): Task => {
  if (rootTests) {
    return {
      command: TEST,
      dependsOn: [...native],
      cache: { input: [...inputs, "!**/.cache/**"] },
    };
  }
  return { command: [], dependsOn: [...native] };
};

const entriesTaskOf = (inputs: Readonly<TaskInputs>): Task => ({
  command: "msch entries",
  cache: { input: [...inputs], output: [`${ENTRIES_DIRECTORY}/**`], untrackedEnv: UNTRACKED_ENV },
});

export const tasksOf = ({
  workspace,
  added,
  usage,
  cargo,
  units,
  compat,
  treeShaking,
  workflows,
  rootTests,
}: TaskOptions): NonNullable<NonNullable<UserConfig["run"]>["tasks"]> => {
  const inputs: TaskInputs = [{ auto: true }, ...workspace.ignoredDirectories, ...NOT_INPUTS];
  const run = commandOf(usage);
  const { native } = workspace.tasks;
  const unitTasks = unitTasksOf({ units, compat, treeShaking, run, inputs });
  const checks: Tasks = {
    check: unitTasks.check,
    ...ownChecksOf({ run, native, inputs }),
    ...toolChecksOf({ run, native, inputs }),
    fu4: workflowTaskOf({ workflows, workspace }, run, inputs),
    attw: attwTaskOf(compat, { native, inputs }),
    compat: unitTasks.compat,
    "tree-shaking": unitTasks.treeShaking,
    ...cargoTasks(cargo),
    ...usageTasks(usage),
  };
  return {
    [ENTRIES_TASK]: entriesTaskOf(inputs),
    ...unitTasks.units,
    ...checks,
    test: testTaskOf(rootTests, native, inputs),
    daily: {
      command: dailyCommandOf(workflows),
      dependsOn: [...native],
      cache: false,
    },
    verify: { command: [], dependsOn: [...workspace.tasks.verify, ...added, ...Rec.keys(checks)] },
    ci: { command: [], dependsOn: [...CI_TASKS, ...workspace.tasks.test] },
  };
};
