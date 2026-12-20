import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Order, Predicate, Record as Rec, String as Str, pipe } from "effect";
import { boolean, constantFrom, record, uniqueArray } from "fast-check";

import { unitTasksOf } from "./unit-tasks.ts";
import type { Tasks } from "./unit-tasks.ts";

/** @hime5 msch.test.unit-tasks.runs */
const RUNS = 100;

/** @hime5 msch.test.unit-tasks.zero */
const ZERO = 0;

/** @hime5 msch.test.unit-tasks.one */
const ONE = 1;

/** @hime5 msch.test.unit-tasks.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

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

const hasEmptyOutput = (task: unknown): boolean => {
  if (!Predicate.isObject(task)) {
    return false;
  }
  const { cache } = task;
  if (!Predicate.isObject(cache)) {
    return false;
  }
  const { output } = cache;
  return Arr.isArray(output) && output.length === ZERO;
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

const expectedChainDeps = (
  prefix: string,
  dirs: readonly string[],
): Readonly<Record<string, readonly string[]>> =>
  pipe(
    dirs,
    Arr.map((dir, index): readonly [string, readonly string[]] => {
      if (index === ZERO) {
        return [`${prefix}${dir}`, ["msch"]];
      }
      return [`${prefix}${dir}`, [`${prefix}${dirs[index - ONE]}`]];
    }),
    Rec.fromEntries,
  );

/** @hime5 msch.test.unit-tasks.package-name-prefix */
const PACKAGE_NAME_PREFIX = "@test/";

const nameOf = (directory: string): string => `${PACKAGE_NAME_PREFIX}${directory}`;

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

oracleProperty({
  id: "msch.unit-tasks.chain-dag-and-cache-exclusion",
  owns: ["src/unit-tasks.ts#unitTasksOf"],
  law: {
    statement:
      "unitTasksOf chains compat tasks sequentially after msch, makes every tree-shaking task depend on the build of its own package alone, sets each task's string cache inputs to the exact union of skill-link exclusions, unrelated workspace exclusions (never excluding itself), and root manifest files for compat, archives empty outputs, and omits compat units from compat.dependsOn in CI.",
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
    compatChain: expectedChainDeps("compat:", plan.directories),
    treeShakingDeps: expectedBuildDeps("tree-shaking:", plan.directories),
    compatInputs: expectedStringInputs(plan.directories, true),
    treeShakingInputs: expectedStringInputs(plan.directories, false),
    allOutputsEmpty: true,
    compatDepends: expectedAggregatorDeps("compat:", plan.directories, plan.inCi),
    treeShakingDepends: expectedAggregatorDeps("tree-shaking:", plan.directories, false),
    hasDotCheck: plan.includeQuotedPath,
    dotQuotesSingleQuote: plan.includeQuotedPath,
    hasEmptyCheck: false,
  }),
  driver: (plan, observe) => {
    const packages = pipe(
      plan.directories,
      Arr.map((directory) => ({
        directory,
        name: nameOf(directory),
        unrelated: pipe(
          plan.directories,
          Arr.filter((other) => other !== directory),
        ),
      })),
    );
    const result = unitTasksOf({
      units: checkUnitsFor(plan.includeQuotedPath),
      concepts: { script: "record-concepts.mjs", configs: [] },
      native: [],
      compat: { workspaces: packages, inCi: plan.inCi },
      treeShaking: packages,
      run: (command: string): string => command,
      inputs: [{ auto: true }],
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
      compatChain: observedChainDeps(result.units, "compat:", plan.directories),
      treeShakingDeps: observedChainDeps(result.units, "tree-shaking:", plan.directories),
      compatInputs: observedStringInputs(result.units, "compat:", plan.directories),
      treeShakingInputs: observedStringInputs(result.units, "tree-shaking:", plan.directories),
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

const expectedConfigExclusions = (
  dirs: readonly string[],
): Readonly<Record<string, readonly string[]>> =>
  pipe(
    [".", ...dirs],
    Arr.map((unit): readonly [string, readonly string[]] => [
      unit,
      Arr.sort(
        pipe(
          dirs,
          Arr.filter((other) => other !== unit),
          Arr.map((other) => `!${other}/vite.config.ts`),
        ),
        Order.String,
      ),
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
  owns: ["src/unit-tasks.ts#unitTasksOf"],
  law: {
    statement:
      "unitTasksOf keeps the vite.config.ts of every other workspace out of a check unit's cache inputs and keeps its own, so that changing one workspace's vite.config.ts leaves the checks of the other workspaces cached.",
    authority: AUTHORITY,
    limits: "Evaluated on generated subsets of workspace directories next to the root unit.",
  },
  histories: {
    arbitrary: record({ directories: dirsArb }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => expectedConfigExclusions(plan.directories),
  driver: (plan, observe) => {
    const result = unitTasksOf({
      units: checkedUnitsOver(plan.directories),
      concepts: { script: "record-concepts.mjs", configs: [] },
      native: [],
      compat: { workspaces: [], inCi: false },
      treeShaking: [],
      run: (command: string): string => command,
      inputs: [{ auto: true }],
    });
    observe(
      "result",
      pipe(
        [".", ...plan.directories],
        Arr.map((unit): readonly [string, readonly string[]] => [
          unit,
          Arr.sort(taskStringInputsOf(result.units[`check:${unit}`]), Order.String),
        ]),
        Rec.fromEntries,
      ),
    );
  },
  check: (_plan, observations, expected) =>
    checkResult(observations, "check units exclude the other workspaces' vite.config.ts", expected),
});
