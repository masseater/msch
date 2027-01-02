import { PACKAGE_JSON_FILE, PNPM_WORKSPACE_FILE, VITE_CONFIG_FILE } from "@r_masseater/glossary";
import { NPMRC_FILE, PNPM_LOCK_FILE } from "@r_masseater/msch-vocabulary";
import { Array as Arr, Record as Rec, String as Str, pipe } from "effect";
import type { Option } from "effect";
import type { UserConfig } from "vite-plus";

import { exclusionsOf, keyedCommand } from "#/repository-config/workspace-manifests/index.ts";
import type { WorkspaceManifests } from "#/repository-config/workspace-manifests/index.ts";
import { ROOT_UNIT } from "#/run-changed/index.ts";
import type { UnitPaths } from "#/run-changed/index.ts";

export type Tasks = NonNullable<NonNullable<UserConfig["run"]>["tasks"]>;

export type Task = Extract<Tasks[string], { readonly command: unknown }>;

export type TaskInputs = NonNullable<Extract<NonNullable<Task["cache"]>, object>["input"]>;

/** @hime5 msch.unit-tasks.package-unit */
export interface PackageUnit {
  readonly directory: string;
  readonly name: string;
  readonly unrelated: readonly string[];
}

/** @hime5 msch.unit-tasks.compat-unit */
export interface CompatUnit extends PackageUnit {
  readonly builds: readonly string[];
}

/** @hime5 msch.unit-tasks.compat-units */
export interface CompatUnits {
  readonly workspaces: readonly CompatUnit[];
  readonly inCi: boolean;
}

/** @hime5 msch.unit-tasks.untracked-env */
export const UNTRACKED_ENV = [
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
  "NODE_COMPILE_CACHE",
  "NODE_USE_ENV_PROXY",
  "OTEL_*",
  "TRACEPARENT",
];

/** @hime5 msch.unit-tasks.decision-switch */
const DECISION_SWITCH = "OXLINT_PLUGIN_DECISION";

/** @hime5 msch.unit-tasks.check-command */
export const CHECK =
  "TSRS_LINT_RUN_EXTERNAL_CODE=1 vp lint --deny-warnings --no-error-on-unmatched-pattern";

/** @hime5 msch.unit-tasks.entries-task */
export const ENTRIES_TASK = "entries";

/** @hime5 msch.unit-tasks.check-unit-prefix */
const CHECK_UNIT = "check:";

/** @hime5 msch.unit-tasks.compat-command */
const COMPAT = "msch publish compat";

/** @hime5 msch.unit-tasks.compat-built-command */
const COMPAT_BUILT = "msch publish compat --built";

/** @hime5 msch.unit-tasks.msch-task */
const MSCH_TASK = "msch";

/** @hime5 msch.unit-tasks.compat-unit-prefix */
const COMPAT_UNIT = "compat:";

/** @hime5 msch.unit-tasks.tree-shaking-command */
const TREE_SHAKING = "msch task tree-shaking";

/** @hime5 msch.unit-tasks.tree-shaking-unit-prefix */
const TREE_SHAKING_UNIT = "tree-shaking:";

/** @hime5 msch.unit-tasks.dist-exclusions */
const DIST_EXCLUSIONS = ["!**/dist", "!**/dist/**"];

/** @hime5 msch.unit-tasks.installed-dist-exclusions */
const INSTALLED_DIST_EXCLUSIONS = ["!**/node_modules/**/dist", "!**/node_modules/**/dist/**"];

/**
 * @hime5 msch.unit-tasks.resolution-files
 * @internal
 */
export const RESOLUTION_FILES: readonly string[] = [
  PACKAGE_JSON_FILE,
  PNPM_WORKSPACE_FILE,
  PNPM_LOCK_FILE,
  NPMRC_FILE,
];

/** @hime5 msch.unit-tasks.quote */
const QUOTE = "'";

const quoted = (path: string): string =>
  `${QUOTE}${Str.replaceAll(QUOTE, `${QUOTE}\\${QUOTE}${QUOTE}`)(path)}${QUOTE}`;

const otherConfigsOf = (units: readonly UnitPaths[], own: string): readonly string[] =>
  pipe(
    units,
    Arr.filter(({ name }) => name !== own && name !== ROOT_UNIT),
    Arr.map(({ name }) => `!${name}/${VITE_CONFIG_FILE}`),
  );

const checkUnitsOf = ({
  units,
  run,
  inputs,
  manifests,
}: Pick<UnitOptions, "inputs" | "manifests" | "run" | "units">): Tasks =>
  pipe(
    units,
    Arr.filter(({ paths }) => Arr.isReadonlyArrayNonEmpty(paths)),
    Arr.map(({ name, paths }): readonly [string, Task] => {
      const command = Arr.join([CHECK, ...pipe(paths, Arr.map(quoted))], " ");
      return [
        `${CHECK_UNIT}${name}`,
        {
          command: run(keyedCommand(manifests)(command)),
          dependsOn: [ENTRIES_TASK],
          cache: {
            input: [...inputs, ...otherConfigsOf(units, name), ...exclusionsOf(manifests)],
            output: [],
            env: [DECISION_SWITCH],
            untrackedEnv: UNTRACKED_ENV,
          },
        },
      ];
    }),
    Rec.fromEntries,
  );

/** @hime5 msch.unit-tasks.skill-links */
export const SKILL_LINKS = ["!.agents/skills/*/**", "!.claude/skills/*/**"];

const notUnder = (directory: string): string => `!${directory}/**`;

/** @hime5 msch.unit-tasks.unit-family */
interface UnitFamily {
  readonly prefix: string;
  readonly command: string;
  readonly inputs: Readonly<TaskInputs>;
}

const unitOf = (
  family: UnitFamily,
  { directory, unrelated }: PackageUnit,
  before: readonly string[],
): readonly [string, Task] => [
  `${family.prefix}${directory}`,
  {
    command: `${family.command} ${quoted(directory)}`,
    dependsOn: [...before],
    cache: {
      input: [...family.inputs, ...SKILL_LINKS, ...pipe(unrelated, Arr.map(notUnder))],
      output: [],
      untrackedEnv: UNTRACKED_ENV,
    },
  },
];

const unitsAfterOf = <Unit extends PackageUnit>(
  packages: readonly Unit[],
  family: UnitFamily,
  after: (unit: Unit) => readonly string[],
): Tasks =>
  pipe(
    packages,
    Arr.map((unit) => unitOf(family, unit, after(unit))),
    Rec.fromEntries,
  );

export const readsBuiltOutputs = (inputs: Readonly<TaskInputs>): Readonly<TaskInputs> =>
  pipe(
    inputs,
    Arr.flatMap((entry): Readonly<TaskInputs> => {
      if (
        typeof entry === "object" &&
        "pattern" in entry &&
        Arr.contains(DIST_EXCLUSIONS, entry.pattern)
      ) {
        return [];
      }
      return [entry];
    }),
    (kept) => [
      ...kept,
      ...pipe(
        INSTALLED_DIST_EXCLUSIONS,
        Arr.map((pattern) => ({ pattern, base: "workspace" as const })),
      ),
    ],
  );

const compatCommandOf = ({ inCi }: CompatUnits): string => {
  if (inCi) {
    return COMPAT;
  }
  return COMPAT_BUILT;
};

const compatOf = ({ inCi }: CompatUnits, units: Tasks): Task => {
  if (inCi) {
    return { command: [], dependsOn: [] };
  }
  return { command: [], dependsOn: Rec.keys(units) };
};

/** @hime5 msch.unit-tasks.unit-options */
export interface UnitOptions {
  readonly units: readonly UnitPaths[];
  readonly compat: CompatUnits;
  readonly treeShaking: readonly PackageUnit[];
  readonly run: (command: string) => string;
  readonly inputs: Readonly<TaskInputs>;
  readonly manifests: Option.Option<WorkspaceManifests>;
}

/** @hime5 msch.unit-tasks.task-map */
export interface UnitTasks {
  readonly units: Tasks;
  readonly check: Task;
  readonly compat: Task;
  readonly treeShaking: Task;
}

export const unitTasksOf = ({
  units,
  compat,
  treeShaking,
  run,
  inputs,
  manifests,
}: UnitOptions): UnitTasks => {
  const checkUnits = checkUnitsOf({ units, run, inputs, manifests });
  const compatUnits = unitsAfterOf(
    compat.workspaces,
    {
      prefix: COMPAT_UNIT,
      command: compatCommandOf(compat),
      inputs: [...readsBuiltOutputs(inputs), ...RESOLUTION_FILES],
    },
    ({ builds }) => [MSCH_TASK, ...builds],
  );
  const treeShakingUnits = unitsAfterOf(
    treeShaking,
    { prefix: TREE_SHAKING_UNIT, command: run(TREE_SHAKING), inputs },
    ({ name }) => [`${name}#build`],
  );
  return {
    units: { ...checkUnits, ...compatUnits, ...treeShakingUnits },
    check: { command: [], dependsOn: Rec.keys(checkUnits) },
    compat: compatOf(compat, compatUnits),
    treeShaking: { command: [], dependsOn: Rec.keys(treeShakingUnits) },
  };
};
