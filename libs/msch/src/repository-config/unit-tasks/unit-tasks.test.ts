import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option, Order, Predicate, Record as Rec, String as Str, pipe } from "effect";
import { boolean, constantFrom, record, uniqueArray } from "fast-check";

import { unitTasksOf } from "./unit-tasks.ts";
import type { Tasks } from "./unit-tasks.ts";

/** @hime5 msch.test.unit-tasks.runs */
const RUNS = 100;

/** @hime5 msch.test.unit-tasks.vacant */
const VACANT = 0;

/** @hime5 msch.test.unit-tasks.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.unit-tasks.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.unit-tasks.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2281 Section 4";

/** @hime5 msch.test.unit-tasks.package-dirs */
const PACKAGE_DIRS: readonly string[] = ["libs/app", "libs/kit", "libs/core", "apps/cli"];

/** @hime5 msch.test.unit-tasks.compat-root-inputs */
const COMPAT_ROOT_INPUTS: readonly string[] = [
  "package.json",
  "pnpm-workspace.yaml",
  "pnpm-lock.yaml",
  ".npmrc",
];

/** @hime5 msch.test.unit-tasks.dist-patterns */
const DIST_PATTERNS: readonly string[] = ["!**/dist", "!**/dist/**"];

/** @hime5 msch.test.unit-tasks.installed-dist-patterns */
const INSTALLED_DIST_PATTERNS: readonly string[] = [
  "!**/node_modules/**/dist",
  "!**/node_modules/**/dist/**",
];

/** @hime5 msch.test.unit-tasks.skill-links */
const SKILL_LINKS: readonly string[] = ["!.agents/skills/*/**", "!.claude/skills/*/**"];

/** @hime5 msch.test.unit-tasks.dirs-arb */
const dirsArb = uniqueArray(constantFrom(...PACKAGE_DIRS));

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const checkResult = (
  observations: readonly Observation[],
  law: string,
  expected: unknown,
): Verdict => differs("result", law, observedAt(observations, "result"), expected) ?? pass;

const taskStringInputsOf = (task: unknown): readonly string[] => {
  if (!Predicate.isObject(task)) {
    return [];
  }
  const { cache } = task;
  if (!Predicate.isObject(cache)) {
    return [];
  }
  const { input } = cache;
  if (!Arr.isArray(input)) {
    return [];
  }
  return pipe(input, Arr.filter(Predicate.isString));
};

const taskEnvOf = (task: unknown): unknown => {
  if (!Predicate.isObject(task) || !Predicate.isObject(task["cache"])) {
    return [];
  }
  return task["cache"]["env"];
};

const taskPatternsOf = (task: unknown): readonly string[] => {
  if (!Predicate.isObject(task)) {
    return [];
  }
  const { cache } = task;
  if (!Predicate.isObject(cache)) {
    return [];
  }
  const { input } = cache;
  if (!Arr.isArray(input)) {
    return [];
  }
  return pipe(
    input,
    Arr.flatMap((entry): readonly string[] => {
      if (Predicate.isObject(entry) && typeof entry["pattern"] === "string") {
        return [entry["pattern"]];
      }
      return [];
    }),
  );
};

const hasEmptyOutput = (task: unknown): boolean => {
  if (!Predicate.isObject(task)) {
    return false;
  }
  const { cache } = task;
  if (!Predicate.isObject(cache)) {
    return false;
  }
  const { output } = cache;
  return Arr.isArray(output) && output.length === VACANT;
};

const taskDepsOf = (task: unknown): readonly string[] => {
  if (!Predicate.isObject(task)) {
    return [];
  }
  const deps = task["dependsOn"];
  if (!Arr.isArray(deps)) {
    return [];
  }
  return pipe(deps, Arr.filter(Predicate.isString));
};

const taskCommandOf = (task: unknown): string => {
  if (Predicate.isObject(task) && typeof task["command"] === "string") {
    return task["command"];
  }
  return "";
};

/** @hime5 msch.test.unit-tasks.package-name-prefix */
const PACKAGE_NAME_PREFIX = "@test/";

const nameOf = (directory: string): string => `${PACKAGE_NAME_PREFIX}${directory}`;

/** @hime5 msch.test.unit-tasks.shared-build */
const SHARED_BUILD = "@test/shared#build";

const buildsOf = (directory: string): readonly string[] => [
  `${nameOf(directory)}#build`,
  SHARED_BUILD,
];

const expectedCompatDeps = (dirs: readonly string[]): Readonly<Record<string, readonly string[]>> =>
  pipe(
    dirs,
    Arr.map((dir): readonly [string, readonly string[]] => [
      `compat:${dir}`,
      ["msch", ...buildsOf(dir)],
    ]),
    Rec.fromEntries,
  );

const expectedCompatCommands = (
  dirs: readonly string[],
  inCi: boolean,
): Readonly<Record<string, string>> =>
  pipe(
    dirs,
    Arr.map((dir): readonly [string, string] => {
      if (inCi) {
        return [`compat:${dir}`, `msch publish compat '${dir}'`];
      }
      return [`compat:${dir}`, `msch publish compat --built '${dir}'`];
    }),
    Rec.fromEntries,
  );

const expectedBuildDeps = (
  prefix: string,
  dirs: readonly string[],
): Readonly<Record<string, readonly string[]>> =>
  pipe(
    dirs,
    Arr.map((dir): readonly [string, readonly string[]] => [
      `${prefix}${dir}`,
      [`${nameOf(dir)}#build`],
    ]),
    Rec.fromEntries,
  );

const observedChainDeps = (
  units: Tasks,
  prefix: string,
  dirs: readonly string[],
): Readonly<Record<string, readonly string[]>> =>
  pipe(
    dirs,
    Arr.map((dir): readonly [string, readonly string[]] => [
      `${prefix}${dir}`,
      taskDepsOf(units[`${prefix}${dir}`]),
    ]),
    Rec.fromEntries,
  );

const patternsOf = (
  units: Tasks,
  prefix: string,
  dirs: readonly string[],
): Readonly<Record<string, readonly string[]>> =>
  pipe(
    dirs,
    Arr.map((dir): readonly [string, readonly string[]] => [
      dir,
      pipe(
        taskPatternsOf(units[`${prefix}${dir}`]),
        Arr.filter((pattern) => Str.includes("dist")(pattern)),
      ),
    ]),
    Rec.fromEntries,
  );

const observedCommands = (
  units: Tasks,
  prefix: string,
  dirs: readonly string[],
): Readonly<Record<string, string>> =>
  pipe(
    dirs,
    Arr.map((dir): readonly [string, string] => [
      `${prefix}${dir}`,
      taskCommandOf(units[`${prefix}${dir}`]),
    ]),
    Rec.fromEntries,
  );

const rootInputsFor = (includeRootInputs: boolean): readonly string[] => {
  if (includeRootInputs) {
    return COMPAT_ROOT_INPUTS;
  }
  return [];
};

const expectedStringInputs = (
  dirs: readonly string[],
  includeRootInputs: boolean,
): Readonly<Record<string, readonly string[]>> =>
  pipe(
    dirs,
    Arr.map((directory): readonly [string, readonly string[]] => {
      const unrelated = pipe(
        dirs,
        Arr.filter((other) => other !== directory),
        Arr.map((other) => `!${other}/**`),
      );
      const roots = rootInputsFor(includeRootInputs);
      return [
        directory,
        Arr.sort(Arr.dedupe([...roots, ...SKILL_LINKS, ...unrelated]), Order.String),
      ];
    }),
    Rec.fromEntries,
  );

const observedStringInputs = (
  units: Tasks,
  prefix: string,
  dirs: readonly string[],
): Readonly<Record<string, readonly string[]>> =>
  pipe(
    dirs,
    Arr.map((directory): readonly [string, readonly string[]] => [
      directory,
      Arr.sort(Arr.dedupe(taskStringInputsOf(units[`${prefix}${directory}`])), Order.String),
    ]),
    Rec.fromEntries,
  );

const expectedAggregatorDeps = (
  prefix: string,
  dirs: readonly string[],
  omitted: boolean,
): readonly string[] => {
  if (omitted) {
    return [];
  }
  return pipe(
    dirs,
    Arr.map((dir) => `${prefix}${dir}`),
  );
};

const checkUnitsFor = (
  includeQuotedPath: boolean,
): readonly { readonly name: string; readonly paths: readonly string[] }[] => {
  if (includeQuotedPath) {
    return [
      { name: ".", paths: ["it's.md"] },
      { name: "empty", paths: [] },
    ];
  }
  return [{ name: "empty", paths: [] }];
};

const packagesOver = (
  directories: readonly string[],
): readonly {
  readonly directory: string;
  readonly name: string;
  readonly unrelated: readonly string[];
  readonly builds: readonly string[];
}[] =>
  pipe(
    directories,
    Arr.map((directory) => ({
      directory,
      name: nameOf(directory),
      unrelated: pipe(
        directories,
        Arr.filter((other) => other !== directory),
      ),
      builds: buildsOf(directory),
    })),
  );

/** @hime5 msch.test.unit-tasks.dist-inputs */
const DIST_INPUTS = [
  { auto: true as const },
  ...pipe(
    DIST_PATTERNS,
    Arr.map((pattern) => ({ pattern, base: "workspace" as const })),
  ),
];

oracleProperty({
  id: "msch.unit-tasks.chain-dag-and-cache-exclusion",
  owns: ["src/repository-config/unit-tasks/unit-tasks.ts#unitTasksOf"],
  law: {
    statement:
      "unitTasksOf makes every compat task depend on msch and the builds of its own dependency closure and on no other compat task, runs it from the existing builds outside CI and builds in the task in CI, lets a compat task read built outputs outside node_modules while a tree-shaking task keeps the repository-wide exclusion of them, makes every tree-shaking task depend on the build of its own package alone, sets each task's string cache inputs to the exact union of skill-link exclusions, unrelated workspace exclusions (never excluding itself), and root manifest files for compat, archives empty outputs, and omits compat units from compat.dependsOn in CI.",
    authority: AUTHORITY,
    limits: "Evaluated on generated subsets of workspace directories with CI toggle.",
  },
  histories: {
    arbitrary: record({
      directories: dirsArb,
      inCi: boolean(),
      includeQuotedPath: boolean(),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    compatDeps: expectedCompatDeps(plan.directories),
    compatCommands: expectedCompatCommands(plan.directories, plan.inCi),
    treeShakingDeps: expectedBuildDeps("tree-shaking:", plan.directories),
    compatInputs: expectedStringInputs(plan.directories, true),
    treeShakingInputs: expectedStringInputs(plan.directories, false),
    compatPatterns: pipe(
      plan.directories,
      Arr.map((dir): readonly [string, readonly string[]] => [dir, [...INSTALLED_DIST_PATTERNS]]),
      Rec.fromEntries,
    ),
    treeShakingPatterns: pipe(
      plan.directories,
      Arr.map((dir): readonly [string, readonly string[]] => [dir, [...DIST_PATTERNS]]),
      Rec.fromEntries,
    ),
    allOutputsEmpty: true,
    compatDepends: expectedAggregatorDeps("compat:", plan.directories, plan.inCi),
    treeShakingDepends: expectedAggregatorDeps("tree-shaking:", plan.directories, false),
    hasDotCheck: plan.includeQuotedPath,
    dotQuotesSingleQuote: plan.includeQuotedPath,
    hasEmptyCheck: false,
  }),
  driver: (plan, observe) => {
    const packages = packagesOver(plan.directories);
    const result = unitTasksOf({
      units: checkUnitsFor(plan.includeQuotedPath),
      compat: { workspaces: packages, inCi: plan.inCi },
      treeShaking: packages,
      run: (command: string): string => command,
      inputs: DIST_INPUTS,
      manifests: Option.none(),
    });
    const dotCommand = taskCommandOf(result.units["check:."]);
    const allOutputsEmpty = pipe(
      plan.directories,
      Arr.every(
        (dir) =>
          hasEmptyOutput(result.units[`compat:${dir}`]) &&
          hasEmptyOutput(result.units[`tree-shaking:${dir}`]),
      ),
    );
    observe("result", {
      compatDeps: observedChainDeps(result.units, "compat:", plan.directories),
      compatCommands: observedCommands(result.units, "compat:", plan.directories),
      treeShakingDeps: observedChainDeps(result.units, "tree-shaking:", plan.directories),
      compatInputs: observedStringInputs(result.units, "compat:", plan.directories),
      treeShakingInputs: observedStringInputs(result.units, "tree-shaking:", plan.directories),
      compatPatterns: patternsOf(result.units, "compat:", plan.directories),
      treeShakingPatterns: patternsOf(result.units, "tree-shaking:", plan.directories),
      allOutputsEmpty,
      compatDepends: taskDepsOf(result.compat),
      treeShakingDepends: taskDepsOf(result.treeShaking),
      hasDotCheck: Rec.has(result.units, "check:."),
      dotQuotesSingleQuote: Str.includes(String.raw`'it'\''s.md'`)(dotCommand),
      hasEmptyCheck: Rec.has(result.units, "check:empty"),
    });
  },
  check: (_plan, observations, expected) =>
    checkResult(
      observations,
      "unit-tasks exact chain DAG and dependency-closure cache exclusions",
      expected,
    ),
});

/** @hime5 msch.test.unit-tasks.check-key */
interface CheckKey {
  readonly inputs: readonly string[];
  readonly env: unknown;
}

const expectedCheckKeys = (dirs: readonly string[]): Readonly<Record<string, CheckKey>> =>
  pipe(
    [".", ...dirs],
    Arr.map((unit): readonly [string, CheckKey] => [
      unit,
      {
        inputs: Arr.sort(
          pipe(
            dirs,
            Arr.filter((other) => other !== unit),
            Arr.map((other) => `!${other}/vite.config.ts`),
          ),
          Order.String,
        ),
        env: ["OXLINT_PLUGIN_DECISION"],
      },
    ]),
    Rec.fromEntries,
  );

const checkedUnitsOver = (
  dirs: readonly string[],
): readonly { readonly name: string; readonly paths: readonly string[] }[] => [
  { name: ".", paths: ["README.md"] },
  ...pipe(
    dirs,
    Arr.map((directory) => ({ name: directory, paths: [directory] })),
  ),
];

oracleProperty({
  id: "msch.unit-tasks.check-ignores-other-workspace-configs",
  owns: ["src/repository-config/unit-tasks/unit-tasks.ts#unitTasksOf"],
  law: {
    statement:
      "unitTasksOf keeps the vite.config.ts of every other workspace out of a check unit's cache inputs and keeps its own, so that changing one workspace's vite.config.ts leaves the checks of the other workspaces cached, and passes the switch of the decision rules on as a part of the key, so that a pass made without asking a model is not taken for one that asked.",
    authority: AUTHORITY,
    limits: "Evaluated on generated subsets of workspace directories next to the root unit.",
  },
  histories: {
    arbitrary: record({ directories: dirsArb }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => expectedCheckKeys(plan.directories),
  driver: (plan, observe) => {
    const result = unitTasksOf({
      units: checkedUnitsOver(plan.directories),
      compat: { workspaces: [], inCi: false },
      treeShaking: [],
      run: (command: string): string => command,
      inputs: [
        { auto: true },
        ...pipe(
          DIST_PATTERNS,
          Arr.map((pattern) => ({ pattern, base: "workspace" as const })),
        ),
      ],
      manifests: Option.none(),
    });
    observe(
      "result",
      pipe(
        [".", ...plan.directories],
        Arr.map((unit): readonly [string, CheckKey] => {
          const task = result.units[`check:${unit}`];
          return [
            unit,
            { inputs: Arr.sort(taskStringInputsOf(task), Order.String), env: taskEnvOf(task) },
          ];
        }),
        Rec.fromEntries,
      ),
    );
  },
  check: (_plan, observations, expected) =>
    checkResult(
      observations,
      "check units exclude the other workspaces' vite.config.ts and key on the decision switch",
      expected,
    ),
});
