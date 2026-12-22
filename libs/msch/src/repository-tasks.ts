import type { ToolSections, GitHooksSection } from "@r_masseater/vite-plus-adopt";
import { Array as Arr, Option, Record as Rec } from "effect";
import type { UserConfig } from "vite-plus";

import type { WorkspaceSettings } from "#/build-workspace-settings/index.ts";
import { USAGE_SPOOL } from "#/config/index.ts";
import type { CargoInput } from "#/derive-cargo-inputs/index.ts";
import type { UnitPaths } from "#/run-changed/index.ts";
import { TOOL_BINS } from "#/tool-bins.ts";
import { ENTRIES_FILE, TASK_NAMES } from "#/workspace/index.ts";

import { CHECK, ENTRIES_TASK, SKILL_LINKS, UNTRACKED_ENV, unitTasksOf } from "./unit-tasks.ts";
import type {
  CompatUnits,
  PackageUnit,
  Task,
  TaskInputs,
  Tasks,
  UnitOptions,
} from "./unit-tasks.ts";

export type { GitHooksSection } from "@r_masseater/vite-plus-adopt";

/** @hime5 msch.repository-tasks.usage-options */
export interface UsageOptions {
  readonly endpoint: string;
}

/** @hime5 msch.repository-tasks.task-options */
export interface TaskOptions {
  readonly workspace: WorkspaceSettings;
  readonly commands: Readonly<Record<string, string>>;
  readonly usage: Option.Option<UsageOptions>;
  readonly cargo: Option.Option<CargoInputs>;
  readonly units: readonly UnitPaths[];
  readonly concepts: UnitOptions["concepts"];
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
const MSCH = "FALLOW_TYPE_AWARE_BACKEND=tsrs msch";

/** @hime5 msch.repository-tasks.y8-command */
const Y8 = `node ${TOOL_BINS.y8}`;

/** @hime5 msch.repository-tasks.wism-command */
const WISM = `node ${TOOL_BINS.wism}`;

/** @hime5 msch.repository-tasks.fu4-command */
const FU4 = `node ${TOOL_BINS.fu4}`;

/** @hime5 msch.repository-tasks.audit-files */
const AUDIT_FILES = ["package.json", "pnpm-workspace.yaml", "pnpm-lock.yaml", ".npmrc"];

/** @hime5 msch.repository-tasks.audit-command */
const AUDIT = Arr.join(
  [
    'copy="$(mktemp -d)"',
    `trap 'rm -rf "$copy"' EXIT`,
    `for file in ${Arr.join(AUDIT_FILES, " ")}; do if [ -f "$file" ]; then cp "$file" "$copy/"; fi; done`,
    '(cd "$copy" && vp pm audit --fix >/dev/null) || exit',
    `added="$(diff pnpm-workspace.yaml "$copy/pnpm-workspace.yaml" | sed -n 's/^> \\(.*\\)$/\\1 # exit: unused/p')"`,
    'if [ -z "$added" ]; then exit 0; fi',
    `printf '%s\\n' "vp pm audit --fix found vulnerable versions. First update them within their ranges with vp update -r --no-save <package>... -- --depth Infinity. For each one still reported by vp pm audit, add its line to overrides in pnpm-workspace.yaml and run vp install:" "$added" >&2`,
    "exit 1",
  ],
  "; ",
);

/** @hime5 msch.repository-tasks.broker-token */
const BROKER_TOKEN = `GH_TOKEN="\${GITHUB_APP_TOKEN:-$GH_TOKEN}"`;

/** @hime5 msch.repository-tasks.daily-command */
const DAILY = `msch exits; msch published --landed; ${BROKER_TOKEN} msch upstream; ${BROKER_TOKEN} msch refs`;

/** @hime5 msch.repository-tasks.daily-workflows-command */
const DAILY_WITH_WORKFLOWS = `${DAILY}; ${BROKER_TOKEN} ${FU4} --online`;

/** @hime5 msch.repository-tasks.test-command */
const TEST = "msch changed -- vp test run --passWithNoTests";

/** @hime5 msch.repository-tasks.cargo-command */
const CARGO =
  "cargo fmt --all --check && cargo clippy --workspace --all-targets --locked -- -D warnings";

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
  y8: Y8,
  wism: WISM,
  fu4: FU4,
} as const;

/** @hime5 msch.repository-tasks.task-commands */
export const MSCH_TASK_COMMANDS = { ...MSCH_VERIFY_COMMANDS, test: TEST } as const;

export const CI_TASKS = [TASK_NAMES.verify, TASK_NAMES.test] as const;

/** @hime5 msch.repository-tasks.usage-task */
const USAGE_TASK = "usage";

/** @hime5 msch.repository-tasks.metered-tasks */
const METERED_TASKS = ["check", "concepts", "msch", "tree-shaking", "y8", "wism", "fu4"] as const;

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
    return lintTaskOf(run(FU4), workspace.tasks.native, inputs);
  }
  return { command: [] };
};

const dailyCommandOf = (workflows: boolean): string => {
  if (workflows) {
    return DAILY_WITH_WORKFLOWS;
  }
  return DAILY;
};

const toolChecksOf = (
  run: (command: string) => string,
  native: readonly string[],
  inputs: Readonly<TaskInputs>,
): Tasks => ({
  msch: lintTaskOf(run(MSCH_VERIFY_COMMANDS.msch), ["concepts", ...native], inputs),
  audit: { command: AUDIT, cache: false },
  deprecations: { command: MSCH_VERIFY_COMMANDS.deprecations, cache: false },
  y8: lintTaskOf(run(Y8), native, inputs),
  wism: lintTaskOf(run(WISM), native, inputs),
  published: { command: MSCH_TASK_COMMANDS.published, cache: false },
});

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
  cache: { input: [...inputs], output: [ENTRIES_FILE], untrackedEnv: UNTRACKED_ENV },
});

export const tasksOf = ({
  workspace,
  commands,
  usage,
  cargo,
  units,
  concepts,
  compat,
  treeShaking,
  workflows,
  rootTests,
}: TaskOptions): NonNullable<NonNullable<UserConfig["run"]>["tasks"]> => {
  const inputs: TaskInputs = [{ auto: true }, ...workspace.ignoredDirectories, ...NOT_INPUTS];
  const run = commandOf(usage);
  const unitTasks = unitTasksOf({
    units,
    concepts,
    native: workspace.tasks.native,
    compat,
    treeShaking,
    run,
    inputs,
  });
  const checks: Tasks = {
    ...commands,
    check: unitTasks.check,
    concepts: unitTasks.concepts,
    ...toolChecksOf(run, workspace.tasks.native, inputs),
    fu4: workflowTaskOf({ workflows, workspace }, run, inputs),
    compat: unitTasks.compat,
    "tree-shaking": unitTasks.treeShaking,
    ...cargoTasks(cargo),
    ...usageTasks(usage),
  };
  return {
    [ENTRIES_TASK]: entriesTaskOf(inputs),
    ...unitTasks.units,
    ...checks,
    test: testTaskOf(rootTests, workspace.tasks.native, inputs),
    daily: {
      command: dailyCommandOf(workflows),
      dependsOn: [...workspace.tasks.native],
      cache: false,
    },
    verify: { command: [], dependsOn: [...workspace.tasks.verify, ...Rec.keys(checks)] },
    ci: { command: [], dependsOn: [...CI_TASKS, ...workspace.tasks.test] },
  };
};

/** @hime5 msch.repository-tasks.reinstall-command */
const REINSTALL = "vp install";

/** @hime5 msch.repository-tasks.verify-entry */
export const VERIFY_ENTRY = "vp exec msch verify ";

/** @hime5 msch.repository-tasks.pre-push-verify */
const PRE_PUSH_VERIFY = `${VERIFY_ENTRY}verify`;

/** @hime5 msch.repository-tasks.git-hooks */
export const GIT_HOOKS = {
  "pre-commit": ["vp staged", "vp exec msch --staged"],
  "commit-msg": ['vp exec msch --commit-msg "$1"'],
  "pre-push": ["vp exec msch --pre-push", PRE_PUSH_VERIFY],
  "post-checkout": [`[ "$3" = 0 ] || ${REINSTALL}`],
  "post-merge": [REINSTALL],
  "post-rewrite": [REINSTALL],
} as const satisfies GitHooksSection;

export const gitHooksOf = (hooks: GitHooksSection = {}): GitHooksSection => ({
  ...GIT_HOOKS,
  ...hooks,
});

export type ToolsSection = NonNullable<ToolSections["tools"]>;

export const toolsOf = (tools: ToolsSection = {}): ToolsSection => ({
  "open-telemetry/opentelemetry-collector-releases": { version: "0.167.0", bin: ["otelcol"] },
  "open-telemetry/weaver": { version: "0.29.0" },
  ...tools,
});
