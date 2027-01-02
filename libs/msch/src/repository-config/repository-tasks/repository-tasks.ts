import { PACKAGE_JSON_FILE, PNPM_WORKSPACE_FILE } from "@r_masseater/glossary";
import type { collectWorkspaceSettings } from "@r_masseater/msch-checks/build-workspace-settings";
import {
  ENTRIES_DIRECTORY,
  NPMRC_FILE,
  PNPM_LOCK_FILE,
  TASK_NAMES,
} from "@r_masseater/msch-vocabulary";
import { Array as Arr, Record as Rec, pipe } from "effect";
import type { Effect, Option } from "effect";
import type { UserConfig } from "vite-plus";

import {
  CHECK,
  ENTRIES_TASK,
  SKILL_LINKS,
  UNTRACKED_ENV,
  readsBuiltOutputs,
  unitTasksOf,
} from "#/repository-config/unit-tasks/index.ts";
import type {
  CompatUnits,
  PackageUnit,
  Task,
  TaskInputs,
  Tasks,
} from "#/repository-config/unit-tasks/index.ts";
import { exclusionsOf, keyedCommand } from "#/repository-config/workspace-manifests/index.ts";
import type { WorkspaceManifests } from "#/repository-config/workspace-manifests/index.ts";
import type { UnitPaths } from "#/run-changed/index.ts";

import { checkInputsOf, testInputsOf } from "./check-inputs.ts";
import { cargoTasks, cargoTestTasks, commandOf, usageTasks } from "./optional-tasks.ts";
import type { CargoOptions, UsageOptions } from "./optional-tasks.ts";
import { TOOL_COMMANDS } from "./tool-commands.ts";

type WorkspaceSettings = Effect.Success<ReturnType<typeof collectWorkspaceSettings>>;

/** @hime5 msch.repository-tasks.task-options */
export interface TaskOptions {
  readonly workspace: WorkspaceSettings;
  readonly added: readonly string[];
  readonly usage: Option.Option<UsageOptions>;
  readonly cargo: Option.Option<CargoOptions>;
  readonly units: readonly UnitPaths[];
  readonly compat: CompatUnits;
  readonly treeShaking: readonly PackageUnit[];
  readonly workflows: boolean;
  readonly rootTests: boolean;
  readonly manifests: Option.Option<WorkspaceManifests>;
}

/** @hime5 msch.repository-tasks.lint-task-exclusions */
const LINT_TASK_EXCLUSIONS = ["!.git/**", ...SKILL_LINKS] as const;

/** @hime5 msch.repository-tasks.format-command */
const FORMAT = "vp fmt --check --no-error-on-unmatched-pattern";

/** @hime5 msch.repository-tasks.msch-command */
const MSCH = "msch --no-history";

/** @hime5 msch.repository-tasks.audit-files */
const AUDIT_FILES: readonly string[] = [
  PACKAGE_JSON_FILE,
  PNPM_WORKSPACE_FILE,
  PNPM_LOCK_FILE,
  NPMRC_FILE,
];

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

/** @hime5 msch.repository-tasks.audit-repository */
const AUDIT_REPOSITORY = `GH_TOKEN="\${GITHUB_APP_TOKEN:-$GH_TOKEN}" msch audit`;

/** @hime5 msch.repository-tasks.test-command */
const TEST = "msch task changed -- vp test run --passWithNoTests";

/** @hime5 msch.repository-tasks.verify-commands */
export const MSCH_VERIFY_COMMANDS = {
  check: CHECK,
  fmt: FORMAT,
  msch: MSCH,
  history: "msch task history",
  audit: AUDIT,
  deprecations: "vp pm audit -- deprecations",
  published: "msch task published",
  ...TOOL_COMMANDS,
} as const;

export const CI_TASKS = [TASK_NAMES.verify, TASK_NAMES.test] as const;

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
  readonly manifests: Option.Option<WorkspaceManifests>;
}

const ownChecksOf = ({ run, native, inputs, manifests }: CheckOptions): Tasks => ({
  fmt: lintTaskOf(keyedCommand(manifests)(FORMAT), [], [...inputs, ...exclusionsOf(manifests)]),
  msch: lintTaskOf(run(MSCH), [...native, ENTRIES_TASK], inputs),
  history: { command: MSCH_VERIFY_COMMANDS.history, cache: false },
  audit: { command: AUDIT, cache: false },
  deprecations: { command: MSCH_VERIFY_COMMANDS.deprecations, cache: false },
  published: { command: MSCH_VERIFY_COMMANDS.published, cache: false },
});

const toolChecksOf = ({ run, native, inputs }: Omit<CheckOptions, "manifests">): Tasks => ({
  y8: lintTaskOf(run(TOOL_COMMANDS.y8), native, inputs),
  wism: lintTaskOf(run(TOOL_COMMANDS.wism), native, inputs),
  hime5: lintTaskOf(run(TOOL_COMMANDS.hime5), native, inputs),
  h56m: lintTaskOf(TOOL_COMMANDS.h56m, native, inputs),
  dependencyRules: lintTaskOf(TOOL_COMMANDS.dependencyRules, native, inputs),
  textlint: lintTaskOf(TOOL_COMMANDS.textlint, native, inputs),
  fallow: lintTaskOf(TOOL_COMMANDS.fallow, [...native, ENTRIES_TASK], inputs),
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
  command: "msch task entries",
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
  manifests,
}: TaskOptions): NonNullable<NonNullable<UserConfig["run"]>["tasks"]> => {
  const inputs = checkInputsOf(workspace.ignoredDirectories);
  const run = commandOf(usage);
  const { native } = workspace.tasks;
  const unitTasks = unitTasksOf({ units, compat, treeShaking, run, inputs, manifests });
  const checks: Tasks = {
    check: unitTasks.check,
    ...ownChecksOf({ run, native, inputs, manifests }),
    ...toolChecksOf({ run, native, inputs }),
    fu4: workflowTaskOf({ workflows, workspace }, run, inputs),
    attw: attwTaskOf(compat, { native, inputs }),
    compat: unitTasks.compat,
    "tree-shaking": unitTasks.treeShaking,
    ...cargoTasks(cargo),
    ...usageTasks(usage),
  };
  const cargoTests = cargoTestTasks(cargo);
  return {
    [ENTRIES_TASK]: entriesTaskOf(inputs),
    ...unitTasks.units,
    ...checks,
    ...cargoTests,
    test: testTaskOf(rootTests, native, testInputsOf(workspace.ignoredDirectories)),
    daily: {
      command: AUDIT_REPOSITORY,
      dependsOn: [...native],
      cache: false,
    },
    verify: { command: [], dependsOn: [...workspace.tasks.verify, ...added, ...Rec.keys(checks)] },
    ci: { command: [], dependsOn: [...CI_TASKS, ...Rec.keys(cargoTests), ...workspace.tasks.test] },
  };
};
