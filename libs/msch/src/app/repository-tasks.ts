import type { ToolSections, GitHooksSection } from "@r_masseater/vite-plus-adopt";
import { Array as Arr, Option, Record as Rec } from "effect";
import type { UserConfig } from "vite-plus";

import type { WorkspaceSettings } from "#/features/build-workspace-settings/index.ts";
import type { CargoInput } from "#/features/derive-cargo-inputs/index.ts";
import { USAGE_SPOOL } from "#/shared/config/index.ts";
import { TOOL_BINS } from "#/shared/lib/tool-bins.ts";
import { TASK_NAMES } from "#/shared/workspace/index.ts";

export type { GitHooksSection } from "@r_masseater/vite-plus-adopt";

/** Task table of a Vite+ run configuration, which every task builder here fills. */
type Tasks = NonNullable<NonNullable<UserConfig["run"]>["tasks"]>;

/** Settings for reporting metered tool usage, naming the endpoint that receives it. */
export interface UsageOptions {
  readonly endpoint: string;
}

/**
 * Everything the root tasks are built from: workspace settings, extra commands, usage reporting and
 * Rust inputs.
 */
export interface TaskOptions {
  readonly workspace: WorkspaceSettings;
  readonly commands: Readonly<Record<string, string>>;
  readonly usage: Option.Option<UsageOptions>;
  readonly cargo: Option.Option<CargoInputs>;
}

/** Files whose changes invalidate the cached Rust format and clippy check. */
export type CargoInputs = readonly CargoInput[];

/**
 * Glob exclusions keeping package stores, temporary files, build output and caches out of task
 * cache keys.
 * @hime5 msch.repository-tasks.not-inputs
 */
const NOT_INPUTS = [
  "!node_modules/.pnpm-store",
  "!node_modules/.pnpm-store/**",
  "!node_modules/.tmp",
  "!node_modules/.tmp/**",
  "!target/**",
  "!node_modules/.vitest-cache/**",
  "!node_modules/.cache/**",
];

/**
 * Environment variables that differ between machines and agents but must not invalidate cached
 * check results.
 * @hime5 msch.repository-tasks.untracked-env
 */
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

/**
 * Shell command running the msch repository checks with the tsrs type-aware backend.
 * @hime5 msch.repository-tasks.msch-command
 */
const MSCH = "FALLOW_TYPE_AWARE_BACKEND=tsrs msch";

/**
 * How many changed source files go to one vp check run, keeping each run within memory.
 * @hime5 msch.repository-tasks.check-batch-sources
 */
const CHECK_BATCH_SOURCES = 1000;

/**
 * Shell command that runs format, lint and type checks on the changed files in batches without
 * stopping at the first error.
 * @hime5 msch.repository-tasks.check-command
 */
const CHECK = `TSRS_LINT_RUN_EXTERNAL_CODE=1 msch changed --batch-sources ${String(CHECK_BATCH_SOURCES)} -- vp check --deny-warnings --continue-on-error --no-error-on-unmatched-pattern`;

/**
 * Shell command checking publish compatibility of the workspaces a change touched.
 * @hime5 msch.repository-tasks.compat-command
 */
const COMPAT = "msch changed -- msch publish compat-changed";

/**
 * Shell command running the y8 linter from its installed bin.
 * @hime5 msch.repository-tasks.y8-command
 */
const Y8 = `node ${TOOL_BINS.y8}`;

/**
 * Shell command running the wism linter from its installed bin.
 * @hime5 msch.repository-tasks.wism-command
 */
const WISM = `node ${TOOL_BINS.wism}`;

/**
 * Shell command running the fu4 linter from its installed bin.
 * @hime5 msch.repository-tasks.fu4-command
 */
const FU4 = `node ${TOOL_BINS.fu4}`;

/**
 * Manifest and lock files copied to a scratch folder so the audit fix runs without touching the
 * real repository.
 * @hime5 msch.repository-tasks.audit-files
 */
const AUDIT_FILES = ["package.json", "pnpm-workspace.yaml", "pnpm-lock.yaml", ".npmrc"];

/**
 * Shell script that runs the audit fix on a copy and fails with instructions when it would add
 * overrides for vulnerable versions.
 * @hime5 msch.repository-tasks.audit-command
 */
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

/**
 * Shell prefix preferring the GitHub App token from the credential broker over the default GitHub
 * token.
 * @hime5 msch.repository-tasks.broker-token
 */
const BROKER_TOKEN = `GH_TOKEN="\${GITHUB_APP_TOKEN:-$GH_TOKEN}"`;

/**
 * Shell command for the daily maintenance checks of exits, landed publishes, upstream and
 * references.
 * @hime5 msch.repository-tasks.daily-command
 */
const DAILY = `msch exits; msch published --landed; ${BROKER_TOKEN} msch upstream; ${BROKER_TOKEN} msch refs`;

/**
 * Shell command running Vitest only for the workspaces a change touched, passing when none have
 * tests.
 * @hime5 msch.repository-tasks.test-command
 */
const TEST = "msch changed -- vp test run --passWithNoTests";

/**
 * Shell command checking Rust formatting and clippy lints across the cargo workspace, treating
 * warnings as errors.
 * @hime5 msch.repository-tasks.cargo-command
 */
const CARGO =
  "cargo fmt --all --check && cargo clippy --workspace --all-targets --locked -- -D warnings";

/** Adds the cached Rust check task when the repository has cargo inputs, and nothing otherwise. */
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

/**
 * Commands of each check that verify runs, keyed by task name, so callers can reuse them outside
 * the task graph.
 * @hime5 msch.repository-tasks.verify-commands
 */
export const MSCH_VERIFY_COMMANDS = {
  check: CHECK,
  msch: MSCH,
  audit: AUDIT,
  published: "msch published",
  compat: COMPAT,
  y8: Y8,
  wism: WISM,
  fu4: FU4,
} as const;

/**
 * Verify commands together with the test command, covering every task msch defines.
 * @hime5 msch.repository-tasks.task-commands
 */
export const MSCH_TASK_COMMANDS = { ...MSCH_VERIFY_COMMANDS, test: TEST } as const;

/**
 * Tasks the ci task depends on: all checks followed by the tests.
 * @hime5 msch.repository-tasks.ci-tasks
 */
export const CI_TASKS = [TASK_NAMES.verify, TASK_NAMES.test] as const;

/**
 * Name of the task that reports metered tool usage after the checks.
 * @hime5 msch.repository-tasks.usage-task
 */
const USAGE_TASK = "usage";

/**
 * Checks whose tool usage is recorded and that the usage report waits for.
 * @hime5 msch.repository-tasks.metered-tasks
 */
const METERED_TASKS = ["check", "msch", "y8", "wism", "fu4"] as const;

/** Prefixes a command so it writes tool usage records into the repository spool. */
export const meteredCommand = (command: string): string =>
  `USAGE_METER_SPOOL="$PWD/${USAGE_SPOOL}" ${command}`;

/** Command that sends the spooled usage records to the configured endpoint. */
const usageCommandOf = ({ endpoint }: UsageOptions): string => `msch usage --endpoint ${endpoint}`;

/** Wraps commands with usage metering only when usage reporting is configured. */
const commandOf =
  (usage: Option.Option<UsageOptions>) =>
  (command: string): string =>
    Option.match(usage, { onNone: () => command, onSome: () => meteredCommand(command) });

/** Adds the usage report task when reporting is configured, and nothing otherwise. */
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

/**
 * Builds the full root task graph: checks, tests, daily maintenance, verify and ci, with caching
 * inputs.
 */
export const tasksOf = ({
  workspace,
  commands,
  usage,
  cargo,
}: TaskOptions): NonNullable<NonNullable<UserConfig["run"]>["tasks"]> => {
  const inputs = [{ auto: true }, ...workspace.ignoredDirectories, ...NOT_INPUTS];
  const run = commandOf(usage);
  const checks: Tasks = {
    ...commands,
    check: {
      command: run(CHECK),
      cache: { input: inputs, untrackedEnv: UNTRACKED_ENV },
    },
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
    compat: { command: COMPAT, dependsOn: ["msch"], cache: false },
    ...cargoTasks(cargo),
    ...usageTasks(usage),
  };
  return {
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

/**
 * Command that reinstalls dependencies after git changes the checked-out tree.
 * @hime5 msch.repository-tasks.reinstall-command
 */
const REINSTALL = "vp install";

/**
 * Default git hooks: staged checks before commit, commit message check, verify before push, and
 * reinstall after checkout, merge or rewrite.
 * @hime5 msch.repository-tasks.git-hooks
 */
export const GIT_HOOKS = {
  "pre-commit": ["vp staged", "vp exec msch --staged"],
  "commit-msg": ['vp exec msch --commit-msg "$1"'],
  "pre-push": ["vp exec msch --pre-push", "vp run verify"],
  "post-checkout": [`[ "$3" = 0 ] || ${REINSTALL}`],
  "post-merge": [REINSTALL],
  "post-rewrite": [REINSTALL],
} as const satisfies GitHooksSection;

/** Merges a repository's own git hooks over the defaults. */
export const gitHooksOf = (hooks: GitHooksSection = {}): GitHooksSection => ({
  ...GIT_HOOKS,
  ...hooks,
});

/** Section of the Vite+ adopt config that pins external tool releases to install. */
export type ToolsSection = NonNullable<ToolSections["tools"]>;

/**
 * Pins the OpenTelemetry collector and Weaver releases that telemetry tests need, plus any tools
 * the repository adds.
 */
export const toolsOf = (tools: ToolsSection = {}): ToolsSection => ({
  "open-telemetry/opentelemetry-collector-releases": { version: "0.166.0", bin: ["otelcol"] },
  "open-telemetry/weaver": { version: "0.28.0" },
  ...tools,
});
