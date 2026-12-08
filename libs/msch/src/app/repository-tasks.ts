import type { ToolSections, GitHooksSection } from "@r_masseater/vite-plus-adopt";
import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import type { WorkspaceSettings } from "#/features/build-workspace-settings/index.ts";
import type { CargoInput } from "#/features/derive-cargo-inputs/index.ts";
import type { UnitPaths } from "#/features/run-changed/index.ts";
import { USAGE_SPOOL } from "#/shared/config/index.ts";
import { TOOL_BINS } from "#/shared/lib/tool-bins.ts";
import { ENTRIES_FILE, TASK_NAMES } from "#/shared/workspace/index.ts";

export type { GitHooksSection } from "@r_masseater/vite-plus-adopt";

type Tasks = NonNullable<NonNullable<UserConfig["run"]>["tasks"]>;

type Task = Extract<Tasks[string], { readonly command: unknown }>;

type TaskInputs = NonNullable<Extract<NonNullable<Task["cache"]>, object>["input"]>;

export interface UsageOptions {
  readonly endpoint: string;
}

export interface TaskOptions {
  readonly workspace: WorkspaceSettings;
  readonly commands: Readonly<Record<string, string>>;
  readonly usage: Option.Option<UsageOptions>;
  readonly cargo: Option.Option<CargoInputs>;
  readonly units: readonly UnitPaths[];
  readonly compat: CompatUnits;
}

export interface CompatWorkspace {
  readonly directory: string;
  readonly unrelated: readonly string[];
}

export interface CompatUnits {
  readonly workspaces: readonly CompatWorkspace[];
  readonly inCi: boolean;
}

export type CargoInputs = readonly CargoInput[];

/** @hime5 msch.repository-tasks.not-inputs Glob exclusions keeping package stores, temporary files, build output and caches out of task cache keys. */
const NOT_INPUTS = [
  "!node_modules/.pnpm-store",
  "!node_modules/.pnpm-store/**",
  "!node_modules/.tmp",
  "!node_modules/.tmp/**",
  "!target/**",
  "!node_modules/.vitest-cache/**",
  "!node_modules/.cache/**",
];

/** @hime5 msch.repository-tasks.untracked-env Environment variables that differ between machines and agents but must not invalidate cached check results. */
const UNTRACKED_ENV = [
  "CLOUDFLARE_ACCOUNT_ID",
  "CLOUDFLARE_AI_GATEWAY_ID",
  "CLOUDFLARE_API_TOKEN",
  "CLAUDECODE",
  "CLAUDE_CODE_REMOTE",
  "GITHUB_ACTIONS",
  "HTTPS_PROXY",
  "https_proxy",
  "NO_PROXY",
  "no_proxy",
  "SSL_CERT_FILE",
  "NODE_EXTRA_CA_CERTS",
];

/** @hime5 msch.repository-tasks.msch-command Shell command running the msch repository checks with the tsrs type-aware backend. */
const MSCH = "FALLOW_TYPE_AWARE_BACKEND=tsrs msch";

/** @hime5 msch.repository-tasks.check-command Shell command that runs format, lint and type checks on the paths appended to it without stopping at the first error. */
const CHECK =
  "TSRS_LINT_RUN_EXTERNAL_CODE=1 vp check --deny-warnings --continue-on-error --no-error-on-unmatched-pattern";

/** @hime5 msch.repository-tasks.entries-task Task that finds the deploy and site entries before the checks whose config lists them, so that loading the config reads one file instead of every source. */
const ENTRIES_TASK = "entries";

/** @hime5 msch.repository-tasks.check-unit-prefix Prefix of the task that checks one unit, a workspace or the files outside every workspace, so that the task cache and the remote cache keep each unit's pass apart. */
const CHECK_UNIT = "check:";

/** @hime5 msch.repository-tasks.compat-command Shell command checking the publish compatibility of the workspace appended to it. */
const COMPAT = "msch publish compat";

/** @hime5 msch.repository-tasks.compat-unit-prefix Prefix of the task that checks the publish compatibility of one workspace, so that the compat jobs of CI fill the remote cache that a push reads. */
const COMPAT_UNIT = "compat:";

/** @hime5 msch.repository-tasks.compat-root-inputs Root files that every compat task reads, since a change to the dependencies or the workspace list can break a package without touching its files. */
const COMPAT_ROOT_INPUTS = ["package.json", "pnpm-workspace.yaml", "pnpm-lock.yaml", ".npmrc"];

/** @hime5 msch.repository-tasks.y8-command Shell command running the y8 linter from its installed bin. */
const Y8 = `node ${TOOL_BINS.y8}`;

/** @hime5 msch.repository-tasks.wism-command Shell command running the wism linter from its installed bin. */
const WISM = `node ${TOOL_BINS.wism}`;

/** @hime5 msch.repository-tasks.fu4-command Shell command running the fu4 linter from its installed bin. */
const FU4 = `node ${TOOL_BINS.fu4}`;

/** @hime5 msch.repository-tasks.audit-files Manifest and lock files copied to a scratch folder so the audit fix runs without touching the real repository. */
const AUDIT_FILES = ["package.json", "pnpm-workspace.yaml", "pnpm-lock.yaml", ".npmrc"];

/** @hime5 msch.repository-tasks.audit-command Shell script that runs the audit fix on a copy and fails with instructions when it would add overrides for vulnerable versions. */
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

/** @hime5 msch.repository-tasks.broker-token Shell prefix preferring the GitHub App token from the credential broker over the default GitHub token. */
const BROKER_TOKEN = `GH_TOKEN="\${GITHUB_APP_TOKEN:-$GH_TOKEN}"`;

/** @hime5 msch.repository-tasks.daily-command Shell command for the daily maintenance checks of exits, landed publishes, upstream and references. */
const DAILY = `msch exits; msch published --landed; ${BROKER_TOKEN} msch upstream; ${BROKER_TOKEN} msch refs`;

/** @hime5 msch.repository-tasks.test-command Shell command running Vitest only for the workspaces a change touched, passing when none have tests. */
const TEST = "msch changed -- vp test run --passWithNoTests";

/** @hime5 msch.repository-tasks.cargo-command Shell command checking Rust formatting and clippy lints across the cargo workspace, treating warnings as errors. */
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

/** @hime5 msch.repository-tasks.verify-commands Commands of each check that verify runs, keyed by task name, so callers can reuse them outside the task graph. */
export const MSCH_VERIFY_COMMANDS = {
  check: CHECK,
  msch: MSCH,
  audit: AUDIT,
  published: "msch published",
  y8: Y8,
  wism: WISM,
  fu4: FU4,
} as const;

/** @hime5 msch.repository-tasks.task-commands Verify commands together with the test command, covering every task msch defines. */
export const MSCH_TASK_COMMANDS = { ...MSCH_VERIFY_COMMANDS, test: TEST } as const;

/** @hime5 msch.repository-tasks.ci-tasks Tasks the ci task depends on: all checks followed by the tests. */
export const CI_TASKS = [TASK_NAMES.verify, TASK_NAMES.test] as const;

/** @hime5 msch.repository-tasks.usage-task Name of the task that reports metered tool usage after the checks. */
const USAGE_TASK = "usage";

/** @hime5 msch.repository-tasks.metered-tasks Checks whose tool usage is recorded and that the usage report waits for. */
const METERED_TASKS = ["check", "msch", "y8", "wism", "fu4"] as const;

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

/** @hime5 msch.repository-tasks.quote Single quote that wraps a path in a shell command. */
const QUOTE = "'";

const quoted = (path: string): string =>
  `${QUOTE}${Str.replaceAll(QUOTE, `${QUOTE}\\${QUOTE}${QUOTE}`)(path)}${QUOTE}`;

const checkUnitsOf = (
  units: readonly UnitPaths[],
  run: (command: string) => string,
  inputs: Readonly<TaskInputs>,
): Tasks =>
  pipe(
    units,
    Arr.filter(({ paths }) => Arr.isReadonlyArrayNonEmpty(paths)),
    Arr.map(({ name, paths }): readonly [string, Task] => {
      const command = Arr.join([CHECK, ...pipe(paths, Arr.map(quoted))], " ");
      return [
        `${CHECK_UNIT}${name}`,
        {
          command: run(command),
          dependsOn: [ENTRIES_TASK],
          cache: { input: [...inputs], untrackedEnv: UNTRACKED_ENV },
        },
      ];
    }),
    Rec.fromEntries,
  );

const compatUnitOf = (workspace: string): string => `${COMPAT_UNIT}${workspace}`;

const notUnder = (directory: string): string => `!${directory}/**`;

const compatUnitsOf = (
  workspaces: readonly CompatWorkspace[],
  inputs: Readonly<TaskInputs>,
): Tasks => {
  const names = pipe(
    workspaces,
    Arr.map(({ directory }) => compatUnitOf(directory)),
  );
  return pipe(
    Arr.zip(names, ["msch", ...names]),
    Arr.zip(workspaces),
    Arr.map(([[name, before], { directory, unrelated }]): readonly [string, Task] => [
      name,
      {
        command: `${COMPAT} ${quoted(directory)}`,
        dependsOn: [before],
        cache: {
          input: [...inputs, ...pipe(unrelated, Arr.map(notUnder)), ...COMPAT_ROOT_INPUTS],
          untrackedEnv: UNTRACKED_ENV,
        },
      },
    ]),
    Rec.fromEntries,
  );
};

const compatOf = ({ inCi }: CompatUnits, units: Tasks): Task => {
  if (inCi) {
    return { command: [], dependsOn: [] };
  }
  return { command: [], dependsOn: Rec.keys(units) };
};

export const tasksOf = ({
  workspace,
  commands,
  usage,
  cargo,
  units,
  compat,
}: TaskOptions): NonNullable<NonNullable<UserConfig["run"]>["tasks"]> => {
  const inputs: TaskInputs = [{ auto: true }, ...workspace.ignoredDirectories, ...NOT_INPUTS];
  const run = commandOf(usage);
  const checkUnits = checkUnitsOf(units, run, inputs);
  const compatUnits = compatUnitsOf(compat.workspaces, inputs);
  const checks: Tasks = {
    ...commands,
    check: { command: [], dependsOn: Rec.keys(checkUnits) },
    msch: {
      command: run(MSCH_VERIFY_COMMANDS.msch),
      dependsOn: ["check", ...workspace.tasks.native],
      cache: false,
    },
    audit: { command: AUDIT, cache: false },
    y8: { command: run(Y8), dependsOn: [...workspace.tasks.native], cache: false },
    wism: { command: run(WISM), dependsOn: [...workspace.tasks.native], cache: false },
    fu4: { command: run(FU4), dependsOn: [...workspace.tasks.native], cache: false },
    published: { command: MSCH_TASK_COMMANDS.published, cache: false },
    compat: compatOf(compat, compatUnits),
    ...cargoTasks(cargo),
    ...usageTasks(usage),
  };
  return {
    [ENTRIES_TASK]: {
      command: "msch entries",
      cache: { input: [...inputs], output: [ENTRIES_FILE], untrackedEnv: UNTRACKED_ENV },
    },
    ...checkUnits,
    ...compatUnits,
    ...checks,
    test: {
      command: TEST,
      dependsOn: ["check", ...workspace.tasks.native],
      cache: { input: [...inputs, "!**/.cache/**"] },
    },
    daily: { command: DAILY, dependsOn: [...workspace.tasks.native], cache: false },
    verify: { command: [], dependsOn: [...workspace.tasks.verify, ...Rec.keys(checks)] },
    ci: { command: [], dependsOn: [...CI_TASKS, ...workspace.tasks.test] },
  };
};

/** @hime5 msch.repository-tasks.reinstall-command Command that reinstalls dependencies after git changes the checked-out tree. */
const REINSTALL = "vp install";

/** @hime5 msch.repository-tasks.git-hooks Default git hooks: staged checks before commit, commit message check, verify before push, and reinstall after checkout, merge or rewrite. */
export const GIT_HOOKS = {
  "pre-commit": ["vp staged", "vp exec msch --staged"],
  "commit-msg": ['vp exec msch --commit-msg "$1"'],
  "pre-push": ["vp exec msch --pre-push", "vp run verify"],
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
  "open-telemetry/opentelemetry-collector-releases": { version: "0.166.0", bin: ["otelcol"] },
  "open-telemetry/weaver": { version: "0.29.0" },
  ...tools,
});
