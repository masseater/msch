import type { GitHooksSection } from "@r_masseater/vite-plus-adopt";
import { Array as Arr, Option, Record as Rec, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import { TASK_NAMES } from "#/entities/workspace/index.ts";
import type { WorkspaceSettings } from "#/features/build-workspace-settings/index.ts";
import type { CargoInput } from "#/features/derive-cargo-inputs/index.ts";
import { USAGE_SPOOL } from "#/shared/config/index.ts";
import { MDLCT_BIN } from "#/shared/lib/mdlct.ts";

export type { GitHooksSection } from "@r_masseater/vite-plus-adopt";

type Tasks = NonNullable<NonNullable<UserConfig["run"]>["tasks"]>;

export interface UsageOptions {
  readonly endpoint: string;
  readonly apiKeyEnv?: string;
}

export interface TaskOptions {
  readonly workspace: WorkspaceSettings;
  readonly commands: Readonly<Record<string, string>>;
  readonly usage: Option.Option<UsageOptions>;
  readonly cargo: Option.Option<CargoInputs>;
}

export type CargoInputs = readonly CargoInput[];

const NOT_INPUTS = [
  "!node_modules/.pnpm-store",
  "!node_modules/.pnpm-store/**",
  "!node_modules/.tmp",
  "!node_modules/.tmp/**",
  "!target/**",
  "!node_modules/.vitest-cache/**",
  "!node_modules/.cache/**",
];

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

const FALLOW_ARGS = [
  "--skip dupes --fail-on-issues --quiet --format compact",
  "dead-code --no-production --fail-on-issues --quiet --format compact",
  "dead-code --no-production --quiet --format json | jq -n 'input | {prop_drilling_chains, thin_wrappers, duplicate_prop_shapes} | with_entries(select(.value | length > 0)) | if length > 0 then halt_error else empty end'",
  "dupes --fail-on-issues --quiet --format compact",
  "security --fail-on-issues --quiet",
];

const FALLOW = pipe(
  FALLOW_ARGS,
  Arr.map((args) => `FALLOW_TYPE_AWARE_BACKEND=tsrs fallow ${args}`),
);

const CHECK_BATCH_SOURCES = 1000;

const CHECK = `TSRS_LINT_RUN_EXTERNAL_CODE=1 msch changed --batch-sources ${String(CHECK_BATCH_SOURCES)} -- vp check --deny-warnings --continue-on-error --no-error-on-unmatched-pattern`;

const COMPAT = "msch changed -- msch publish compat-changed";

const SKILLS = `node ${MDLCT_BIN} check`;

const AUDIT_FILES = ["package.json", "pnpm-workspace.yaml", "pnpm-lock.yaml", ".npmrc"];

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

const BROKER_TOKEN = `GH_TOKEN="\${GITHUB_APP_TOKEN:-$GH_TOKEN}"`;
const AGENT_STATE = `"\${RUNNER_TEMP:-\${TMPDIR:-/tmp}}/msch-agents"`;

const DAILY = `msch exits; ${BROKER_TOKEN} msch upstream; ${BROKER_TOKEN} msch callers; ${BROKER_TOKEN} msch refs; refs=$?; msch agents ${AGENT_STATE} && exit "$refs"`;

const TEST = "msch changed -- vp test run --passWithNoTests";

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

export const MSCH_VERIFY_COMMANDS = {
  fallow: FALLOW,
  check: CHECK,
  msch: "msch",
  audit: AUDIT,
  published: "msch published",
  compat: COMPAT,
  skills: SKILLS,
} as const;

export const MSCH_TASK_COMMANDS = { ...MSCH_VERIFY_COMMANDS, test: TEST } as const;

export const CI_TASKS = [TASK_NAMES.verify, TASK_NAMES.test] as const;

const USAGE_TASK = "usage";

const METERED_TASKS = ["check", "msch"] as const;

export const meteredCommand = (command: string): string =>
  `USAGE_METER_SPOOL="$PWD/${USAGE_SPOOL}" ${command}`;

const usageCommandOf = ({ endpoint, apiKeyEnv }: UsageOptions): string =>
  pipe(
    Option.fromUndefinedOr(apiKeyEnv),
    Option.match({
      onNone: () => `msch usage --endpoint ${endpoint}`,
      onSome: (name) => `msch usage --endpoint ${endpoint} --api-key-env ${name}`,
    }),
  );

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
    fallow: {
      command: FALLOW,
      cache: {
        input: [...inputs, "!.fallow/**", "!**/dist/**", "!**/.fallow-verified"],
        output: [],
      },
    },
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
    skills: { command: SKILLS, cache: { input: inputs, output: [] } },
    published: { command: MSCH_TASK_COMMANDS.published, cache: false },
    compat: { command: COMPAT, dependsOn: ["msch", "fallow"], cache: false },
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

const REINSTALL = "vp install";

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
