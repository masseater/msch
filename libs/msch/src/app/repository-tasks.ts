import { Array as Arr, Record as Rec, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import type { WorkspaceSettings } from "#/features/build-workspace-settings/index.ts";

type Tasks = NonNullable<NonNullable<UserConfig["run"]>["tasks"]>;

export interface TaskOptions {
  readonly workspace: WorkspaceSettings;
  readonly commands: Readonly<Record<string, string>>;
}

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

const CHECK = `TSRS_LINT_RUN_EXTERNAL_CODE=1 msch changed --batch-sources ${String(CHECK_BATCH_SOURCES)} -- vp check --deny-warnings --continue-on-error`;

const COMPAT = "msch changed -- msch publish compat-changed";

const AUDIT =
  'before="$(cksum pnpm-workspace.yaml)"; vp pm audit --fix || exit; if [ "$before" != "$(cksum pnpm-workspace.yaml)" ]; then echo "vp pm audit --fix rewrote pnpm-workspace.yaml. Run vp install and commit the diff." >&2; exit 1; fi';

const BROKER_TOKEN = `GH_TOKEN="\${GITHUB_APP_TOKEN:-$GH_TOKEN}"`;
const AGENT_STATE = `"\${RUNNER_TEMP:-\${TMPDIR:-/tmp}}/msch-agents"`;

const DAILY = `msch exits; ${BROKER_TOKEN} msch upstream; ${BROKER_TOKEN} msch callers; ${BROKER_TOKEN} msch refs; refs=$?; msch agents ${AGENT_STATE} && exit "$refs"`;

const TEST = "msch changed -- vp test run --passWithNoTests";

export const MSCH_TASK_COMMANDS = {
  fallow: FALLOW,
  check: CHECK,
  test: TEST,
  msch: "msch",
  audit: AUDIT,
  published: "msch published",
  compat: COMPAT,
} as const;

export const tasksOf = ({
  workspace,
  commands,
}: TaskOptions): NonNullable<NonNullable<UserConfig["run"]>["tasks"]> => {
  const inputs = [{ auto: true }, ...workspace.ignoredDirectories, ...NOT_INPUTS];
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
      command: CHECK,
      cache: { input: inputs, untrackedEnv: UNTRACKED_ENV },
    },
    test: {
      command: TEST,
      dependsOn: ["check", ...workspace.tasks.native],
      cache: { input: [...inputs, "!**/.cache/**"] },
    },
    msch: { command: "msch", dependsOn: ["check", ...workspace.tasks.native], cache: false },
    audit: { command: AUDIT, cache: false },
    published: { command: MSCH_TASK_COMMANDS.published, cache: false },
    compat: { command: COMPAT, cache: false },
  };
  return {
    ...checks,
    daily: { command: DAILY, dependsOn: [...workspace.tasks.native], cache: false },
    verify: { command: [], dependsOn: [...workspace.tasks.verify, ...Rec.keys(checks)] },
  };
};
