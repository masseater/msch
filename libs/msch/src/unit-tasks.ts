import { Array as Arr, Record as Rec, String as Str, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import { conceptsTaskOf, factsFileOf } from "#/concept-facts.ts";
import type { ConceptUnits } from "#/concept-facts.ts";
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

/** @hime5 msch.unit-tasks.check-command */
export const CHECK =
  "TSRS_LINT_RUN_EXTERNAL_CODE=1 vp check --deny-warnings --continue-on-error --no-error-on-unmatched-pattern";

/** @hime5 msch.unit-tasks.entries-task */
export const ENTRIES_TASK = "entries";

/** @hime5 msch.unit-tasks.check-unit-prefix */
const CHECK_UNIT = "check:";

/** @hime5 msch.unit-tasks.node */
const NODE = "node";

/** @hime5 msch.unit-tasks.compat-command */
const COMPAT = "msch publish compat";

/** @hime5 msch.unit-tasks.compat-built-command */
const COMPAT_BUILT = "msch publish compat --built";

/** @hime5 msch.unit-tasks.msch-task */
const MSCH_TASK = "msch";

/** @hime5 msch.unit-tasks.compat-unit-prefix */
const COMPAT_UNIT = "compat:";

/** @hime5 msch.unit-tasks.tree-shaking-command */
const TREE_SHAKING = "msch tree-shaking";

/** @hime5 msch.unit-tasks.tree-shaking-unit-prefix */
const TREE_SHAKING_UNIT = "tree-shaking:";

/** @hime5 msch.unit-tasks.dist-exclusions */
const DIST_EXCLUSIONS = ["!**/dist", "!**/dist/**"];

/** @hime5 msch.unit-tasks.installed-dist-exclusions */
const INSTALLED_DIST_EXCLUSIONS = ["!**/node_modules/**/dist", "!**/node_modules/**/dist/**"];

/** @hime5 msch.unit-tasks.compat-root-inputs */
const COMPAT_ROOT_INPUTS = ["package.json", "pnpm-workspace.yaml", "pnpm-lock.yaml", ".npmrc"];

/** @hime5 msch.unit-tasks.config-file */
const CONFIG_FILE = "vite.config.ts";

/** @hime5 msch.unit-tasks.quote */
const QUOTE = "'";

const quoted = (path: string): string =>
  `${QUOTE}${Str.replaceAll(QUOTE, `${QUOTE}\\${QUOTE}${QUOTE}`)(path)}${QUOTE}`;

const otherConfigsOf = (units: readonly UnitPaths[], own: string): readonly string[] =>
  pipe(
    units,
    Arr.filter(({ name }) => name !== own && name !== ROOT_UNIT),
    Arr.map(({ name }) => `!${name}/${CONFIG_FILE}`),
  );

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
          cache: {
            input: [...inputs, ...otherConfigsOf(units, name)],
            output: [],
            untrackedEnv: UNTRACKED_ENV,
          },
        },
      ];
    }),
    Rec.fromEntries,
  );

const conceptUnitsOf = ({
  concepts,
  native,
  run,
  inputs,
}: Pick<UnitOptions, "concepts" | "native" | "run" | "inputs">): Tasks =>
  pipe(
    concepts.configs,
    Arr.map((config): readonly [string, Task] => [
      conceptsTaskOf(config),
      {
        command: run(`${NODE} ${quoted(concepts.script)} ${quoted(config)}`),
        dependsOn: [...native],
        cache: { input: [...inputs], output: [factsFileOf(config)], untrackedEnv: UNTRACKED_ENV },
      },
    ]),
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

const readsBuiltOutputs = (inputs: Readonly<TaskInputs>): Readonly<TaskInputs> =>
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
  readonly concepts: ConceptUnits;
  readonly native: readonly string[];
  readonly compat: CompatUnits;
  readonly treeShaking: readonly PackageUnit[];
  readonly run: (command: string) => string;
  readonly inputs: Readonly<TaskInputs>;
}

/** @hime5 msch.unit-tasks.unit-tasks */
export interface UnitTasks {
  readonly units: Tasks;
  readonly check: Task;
  readonly concepts: Task;
  readonly compat: Task;
  readonly treeShaking: Task;
}

export const unitTasksOf = ({
  units,
  concepts,
  native,
  compat,
  treeShaking,
  run,
  inputs,
}: UnitOptions): UnitTasks => {
  const checkUnits = checkUnitsOf(units, run, inputs);
  const conceptUnits = conceptUnitsOf({ concepts, native, run, inputs });
  const compatUnits = unitsAfterOf(
    compat.workspaces,
    {
      prefix: COMPAT_UNIT,
      command: compatCommandOf(compat),
      inputs: [...readsBuiltOutputs(inputs), ...COMPAT_ROOT_INPUTS],
    },
    ({ builds }) => [MSCH_TASK, ...builds],
  );
  const treeShakingUnits = unitsAfterOf(
    treeShaking,
    { prefix: TREE_SHAKING_UNIT, command: run(TREE_SHAKING), inputs },
    ({ name }) => [`${name}#build`],
  );
  return {
    units: { ...checkUnits, ...conceptUnits, ...compatUnits, ...treeShakingUnits },
    check: { command: [], dependsOn: Rec.keys(checkUnits) },
    concepts: { command: [], dependsOn: Rec.keys(conceptUnits) },
    compat: compatOf(compat, compatUnits),
    treeShaking: { command: [], dependsOn: Rec.keys(treeShakingUnits) },
  };
};
