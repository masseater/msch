import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option, Order, Predicate, Record as Rec, String as Str, pipe } from "effect";
import { boolean, constantFrom, record, uniqueArray } from "fast-check";

import type { WorkspaceSettings } from "#/build-workspace-settings/index.ts";
import { USAGE_SPOOL } from "#/config/index.ts";

import { MSCH_VERIFY_COMMANDS, gitHooksOf, tasksOf } from "./repository-tasks.ts";
import type { CargoInputs, GitHooksSection, TaskOptions } from "./repository-tasks.ts";
import { SKILL_LINKS, UNTRACKED_ENV } from "./unit-tasks.ts";
import type { Tasks } from "./unit-tasks.ts";

/** @hime5 msch.test.repository-tasks.runs */
const RUNS = 100;

/** @hime5 msch.test.repository-tasks.zero */
const ZERO = 0;

/** @hime5 msch.test.repository-tasks.one */
const ONE = 1;

/** @hime5 msch.test.repository-tasks.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 msch.test.repository-tasks.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2281 Section 4";

/** @hime5 msch.test.repository-tasks.unit-names */
const UNIT_NAMES: readonly string[] = [".", "libs/app", "libs/kit", "apps/web"];

/** @hime5 msch.test.repository-tasks.concept-configs */
const CONCEPT_CONFIGS: readonly string[] = ["tsconfig.json", "libs/app/tsconfig.json"];

/** @hime5 msch.test.repository-tasks.record-script */
const RECORD_SCRIPT = "node_modules/@r_masseater/msch/dist/check-concepts/record-concepts.mjs";

/** @hime5 msch.test.repository-tasks.package-name-prefix */
const PACKAGE_NAME_PREFIX = "@test/";

/** @hime5 msch.test.repository-tasks.concept-units */
const CONCEPT_UNITS: readonly string[] = ["concepts:.", "concepts:libs/app"];

/** @hime5 msch.test.repository-tasks.package-dirs */
const PACKAGE_DIRS: readonly string[] = ["libs/app", "libs/kit", "libs/core"];

/** @hime5 msch.test.repository-tasks.core-checks */
const CORE_CHECKS: readonly string[] = [
  "check",
  "concepts",
  "msch",
  "audit",
  "deprecations",
  "y8",
  "wism",
  "fu4",
  "published",
  "compat",
  "tree-shaking",
];

/** @hime5 msch.test.repository-tasks.hook-names */
const HOOK_NAMES: readonly (keyof GitHooksSection)[] = [
  "pre-commit",
  "commit-msg",
  "pre-push",
  "post-checkout",
  "post-merge",
  "post-rewrite",
];

/** @hime5 msch.test.repository-tasks.custom-hook */
const CUSTOM_HOOK: readonly string[] = ["vp exec custom-hook"];

/** @hime5 msch.test.repository-tasks.reinstall-hook */
const REINSTALL_HOOK: readonly string[] = ["vp install"];

/** @hime5 msch.test.repository-tasks.units-arb */
const unitsArb = uniqueArray(constantFrom(...UNIT_NAMES));

/** @hime5 msch.test.repository-tasks.packages-arb */
const packagesArb = uniqueArray(constantFrom(...PACKAGE_DIRS));

/** @hime5 msch.test.repository-tasks.hook-arb */
const hookArb = constantFrom(...HOOK_NAMES);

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

const workspaceFixture = (verifyTasks: readonly string[]): WorkspaceSettings => ({
  lint: {
    overrides: [],
    oracles: [],
    shadcnUi: [],
    publicEntries: [],
    deployEntries: [],
    siteEntries: [],
    launchedEntries: [],
    alchemyRuntimeClasses: [],
  },
  members: ["libs/kit"],
  plugins: [],
  ignoredDirectories: [],
  testProjects: [{ root: "libs/kit", test: { name: "libs/kit" } }],
  tasks: { verify: verifyTasks, test: [], native: [] },
  devDependencies: {},
  dependencies: {},
  indexSkill: Option.none(),
  fallow: [],
});

const dependsOnOf = (tasks: Tasks, name: string): readonly string[] => {
  const task = tasks[name];
  if (typeof task !== "object" || !("dependsOn" in task) || !Arr.isArray(task.dependsOn)) {
    return [];
  }
  return pipe(task.dependsOn, Arr.filter(Predicate.isString));
};

const analyzeDag = (
  tasks: Tasks,
  root: string,
): { readonly reachable: readonly string[]; readonly hasCycle: boolean } => {
  const visited = new Set<string>();
  const visiting = new Set<string>();
  let hasCycle = false;
  const visit = (node: string): void => {
    if (visiting.has(node)) {
      hasCycle = true;
      return;
    }
    if (visited.has(node)) {
      return;
    }
    visiting.add(node);
    for (const dep of dependsOnOf(tasks, node)) {
      visit(dep);
    }
    visiting.delete(node);
    visited.add(node);
  };
  visit(root);
  return { reachable: Arr.sort([...visited], Order.String), hasCycle };
};

const commandOfTask = (tasks: Tasks, name: string): string => {
  const task = tasks[name];
  if (typeof task === "object" && "command" in task && typeof task.command === "string") {
    return task.command;
  }
  return "";
};

const optionalList = (condition: boolean, items: readonly string[]): readonly string[] => {
  if (condition) {
    return items;
  }
  return [];
};

const expectedReachableOf = (plan: {
  readonly nonEmptyUnits: readonly string[];
  readonly packages: readonly string[];
  readonly inCi: boolean;
  readonly hasCargo: boolean;
  readonly hasUsage: boolean;
  readonly hasExtraVerify: boolean;
}): readonly string[] => {
  const unitChecks = pipe(
    plan.nonEmptyUnits,
    Arr.map((name) => `check:${name}`),
  );
  const compatChecks = pipe(
    plan.packages,
    Arr.map((dir) => `compat:${dir}`),
  );
  const treeShakingChecks = pipe(
    plan.packages,
    Arr.map((dir) => `tree-shaking:${dir}`),
  );
  const packageBuilds = pipe(
    plan.packages,
    Arr.map((dir) => `${PACKAGE_NAME_PREFIX}${dir}#build`),
  );
  return Arr.sort(
    Arr.dedupe([
      "verify",
      ...CORE_CHECKS,
      ...optionalList(plan.nonEmptyUnits.length > ZERO, ["entries"]),
      ...unitChecks,
      ...CONCEPT_UNITS,
      ...optionalList(!plan.inCi, compatChecks),
      ...treeShakingChecks,
      ...packageBuilds,
      ...optionalList(plan.hasCargo, ["cargo"]),
      ...optionalList(plan.hasUsage, ["usage"]),
      ...optionalList(plan.hasExtraVerify, ["custom-verify"]),
    ]),
    Order.String,
  );
};

const unitPathFor = (name: string): string => {
  if (name === ".") {
    return "README.md";
  }
  return name;
};

const unitOf = (name: string): TaskOptions["units"][number] => ({
  name,
  paths: [unitPathFor(name)],
});

const packageUnitsFor = (packages: readonly string[]): TaskOptions["treeShaking"] =>
  pipe(
    packages,
    Arr.map((directory) => ({
      directory,
      name: `${PACKAGE_NAME_PREFIX}${directory}`,
      unrelated: pipe(
        packages,
        Arr.filter((other) => other !== directory),
      ),
    })),
  );

const buildTasksForPlan = (plan: {
  readonly nonEmptyUnits: readonly string[];
  readonly includeEmptyUnit: boolean;
  readonly packages: readonly string[];
  readonly inCi: boolean;
  readonly hasCargo: boolean;
  readonly hasUsage: boolean;
  readonly hasExtraVerify: boolean;
  readonly workflows: boolean;
  readonly rootTests: boolean;
}): Tasks => {
  const cargoInputs: CargoInputs = [{ pattern: "libs/**", base: "workspace" }];
  const packageUnits = packageUnitsFor(plan.packages);
  const units = pipe(plan.nonEmptyUnits, Arr.map(unitOf));
  if (plan.includeEmptyUnit) {
    units.push({ name: "empty", paths: [] });
  }
  const usage = Option.liftPredicate({ endpoint: "https://usage.example" }, () => plan.hasUsage);
  const cargo = Option.liftPredicate(cargoInputs, () => plan.hasCargo);
  return tasksOf({
    workspace: workspaceFixture(optionalList(plan.hasExtraVerify, ["custom-verify"])),
    commands: {},
    usage,
    cargo,
    units,
    concepts: { script: RECORD_SCRIPT, configs: CONCEPT_CONFIGS },
    compat: {
      workspaces: pipe(
        packageUnits,
        Arr.map((unit) => ({ ...unit, builds: [`${unit.name}#build`] })),
      ),
      inCi: plan.inCi,
    },
    treeShaking: packageUnits,
    workflows: plan.workflows,
    rootTests: plan.rootTests,
  });
};

const changedHookKeys = (hooks: GitHooksSection, defaults: GitHooksSection): readonly string[] =>
  pipe(
    HOOK_NAMES,
    Arr.filter((name) => Arr.join(hooks[name] ?? [], "|") !== Arr.join(defaults[name] ?? [], "|")),
  );

oracleProperty({
  id: "msch.repository-tasks.verify-dag-reachability",
  owns: ["src/repository-tasks.ts#tasksOf"],
  law: {
    statement:
      "The exact set of tasks topologically reachable from root verify equals verify plus core checks, non-empty check units (with entries), one concept unit per tsconfig.json, compat units outside CI, tree-shaking units each reaching only the build of its own package, optional cargo/usage, and custom workspace verify tasks, with zero cycles, no empty unit task, daily omitting msch callers, test waiting for no check, so that CI can run the tests beside the checks instead of after them, msch metered iff usage is configured, and the root test task runs Vitest iff some project is tested from the root, so that a repository whose every workspace tests itself still has a root test task that passes.",
    authority: AUTHORITY,
    limits: "Evaluated on generated workspace unit, package, cargo, usage, and CI combinations.",
  },
  histories: {
    arbitrary: record({
      nonEmptyUnits: unitsArb,
      includeEmptyUnit: boolean(),
      packages: packagesArb,
      inCi: boolean(),
      hasCargo: boolean(),
      hasUsage: boolean(),
      hasExtraVerify: boolean(),
      workflows: boolean(),
      rootTests: boolean(),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    hasCycle: false,
    reachable: expectedReachableOf(plan),
    cargoDefined: plan.hasCargo,
    usageDefined: plan.hasUsage,
    mschMetered: plan.hasUsage,
    dailyHasCallers: false,
    testWaitsForChecks: false,
    emptyUnitDefined: false,
    testRunsVitest: plan.rootTests,
  }),
  driver: (plan, observe) => {
    const tasks = buildTasksForPlan(plan);
    const dag = analyzeDag(tasks, "verify");
    observe("result", {
      hasCycle: dag.hasCycle,
      reachable: dag.reachable,
      cargoDefined: Rec.has(tasks, "cargo"),
      usageDefined: Rec.has(tasks, "usage"),
      mschMetered: Str.includes("USAGE_METER_SPOOL=")(commandOfTask(tasks, "msch")),
      dailyHasCallers: Str.includes("msch callers")(commandOfTask(tasks, "daily")),
      testWaitsForChecks: pipe(
        analyzeDag(tasks, "test").reachable,
        Arr.some((task) => task === "check" || task === "msch"),
      ),
      emptyUnitDefined: Rec.has(tasks, "check:empty"),
      testRunsVitest: Str.includes("vp test run")(commandOfTask(tasks, "test")),
    });
  },
  check: (_plan, observations, expected) =>
    checkResult(observations, "verify task DAG exact reachability and acyclicity", expected),
});

/** @hime5 msch.test.repository-tasks.required-lint-exclusions */
const REQUIRED_LINT_EXCLUSIONS: readonly string[] = [
  `!${USAGE_SPOOL}`,
  `!${USAGE_SPOOL}/**`,
  "!**/node_modules/.cache/**",
  "!.git/**",
  ...SKILL_LINKS,
];

/** @hime5 msch.test.repository-tasks.daily-fu4-suffix */
const DAILY_FU4_SUFFIX = `; GH_TOKEN="\${GITHUB_APP_TOKEN:-$GH_TOKEN}" MSCH_ZIZMOR_ONLINE=true ${MSCH_VERIFY_COMMANDS.fu4}`;

const taskCacheOf = (
  tasks: Tasks,
  name: string,
): Option.Option<Readonly<Record<string, unknown>>> => {
  const task = tasks[name];
  if (Predicate.isObject(task) && "cache" in task && Predicate.isObject(task.cache)) {
    return Option.some(task.cache);
  }
  return Option.none();
};

const hasAutoInput = (cache: Readonly<Record<string, unknown>>): boolean =>
  Arr.isArray(cache["input"]) &&
  pipe(
    cache["input"],
    Arr.some((entry) => Predicate.isObject(entry) && entry["auto"] === true),
  );

const hasRequiredExclusions = (cache: Readonly<Record<string, unknown>>): boolean => {
  if (!Arr.isArray(cache["input"])) {
    return false;
  }
  const strings = pipe(cache["input"], Arr.filter(Predicate.isString));
  return pipe(
    REQUIRED_LINT_EXCLUSIONS,
    Arr.every((required) => Arr.contains(strings, required)),
  );
};

const hasEmptyOutput = (cache: Readonly<Record<string, unknown>>): boolean =>
  Arr.isArray(cache["output"]) && cache["output"].length === ZERO;

const hasUntrackedEnv = (cache: Readonly<Record<string, unknown>>): boolean =>
  Arr.isArray(cache["untrackedEnv"]) &&
  Arr.join(pipe(cache["untrackedEnv"], Arr.filter(Predicate.isString)), "|") ===
    Arr.join(UNTRACKED_ENV, "|");

const linterCacheValid = (tasks: Tasks, name: string): boolean =>
  Option.exists(
    taskCacheOf(tasks, name),
    (cache) =>
      hasAutoInput(cache) &&
      hasRequiredExclusions(cache) &&
      hasEmptyOutput(cache) &&
      hasUntrackedEnv(cache),
  );

oracleProperty({
  id: "msch.repository-tasks.lint-caches-and-daily-online",
  owns: ["src/repository-tasks.ts#tasksOf"],
  law: {
    statement:
      "tasksOf enables task caching on msch, y8, wism, and fu4 with auto inputs, usage spool, nested cache, .git, and skill link exclusions, empty outputs, and UNTRACKED_ENV, never makes msch wait for check, while daily ends with a broker-authenticated fu4 whose zizmor audits ask GitHub. In a repository without workflow or action files, fu4 is an empty task and daily leaves it out, because fu4 fails when it finds no file.",
    authority: AUTHORITY,
    limits: "Evaluated on generated workspace unit, package, cargo, usage, and CI combinations.",
  },
  histories: {
    arbitrary: record({
      nonEmptyUnits: unitsArb,
      includeEmptyUnit: boolean(),
      packages: packagesArb,
      inCi: boolean(),
      hasCargo: boolean(),
      hasUsage: boolean(),
      hasExtraVerify: boolean(),
      workflows: boolean(),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    mschCached: true,
    mschIndependentOfCheck: true,
    y8Cached: true,
    wismCached: true,
    fu4Cached: plan.workflows,
    dailyEndsWithOnlineFu4: plan.workflows,
  }),
  driver: (plan, observe) => {
    const tasks = buildTasksForPlan({ ...plan, rootTests: true });
    observe("result", {
      mschCached: linterCacheValid(tasks, "msch"),
      mschIndependentOfCheck: !Arr.contains(dependsOnOf(tasks, "msch"), "check"),
      y8Cached: linterCacheValid(tasks, "y8"),
      wismCached: linterCacheValid(tasks, "wism"),
      fu4Cached: linterCacheValid(tasks, "fu4"),
      dailyEndsWithOnlineFu4: Str.endsWith(DAILY_FU4_SUFFIX)(commandOfTask(tasks, "daily")),
    });
  },
  check: (_plan, observations, expected) =>
    checkResult(
      observations,
      "linter task caches, msch not waiting for check, and daily fu4 with online zizmor audits",
      expected,
    ),
});

oracleProperty({
  id: "msch.repository-tasks.git-hooks-override",
  owns: ["src/repository-tasks.ts#gitHooksOf"],
  law: {
    statement:
      "gitHooksOf replaces only the hook keys provided in overrides and preserves every default git hook command list (including post-merge and post-rewrite dependency reinstall hooks) unchanged.",
    authority: AUTHORITY,
    limits: "Evaluated over all six git hook names.",
  },
  histories: {
    arbitrary: record({
      overridden: hookArb,
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    overriddenCommands: [...CUSTOM_HOOK],
    changedHooks: [plan.overridden],
    nonEmptyDefaultCount: HOOK_NAMES.length,
    postMerge: [...REINSTALL_HOOK],
    postRewrite: [...REINSTALL_HOOK],
  }),
  driver: (plan, observe) => {
    const hooks = gitHooksOf({ [plan.overridden]: [...CUSTOM_HOOK] });
    const defaults = gitHooksOf();
    const nonEmptyDefaultCount = pipe(
      HOOK_NAMES,
      Arr.filter((name) => Arr.isReadonlyArrayNonEmpty(defaults[name] ?? [])),
    ).length;
    observe("result", {
      overriddenCommands: [...(hooks[plan.overridden] ?? [])],
      changedHooks: changedHookKeys(hooks, defaults),
      nonEmptyDefaultCount,
      postMerge: [...(defaults["post-merge"] ?? [])],
      postRewrite: [...(defaults["post-rewrite"] ?? [])],
    });
  },
  check: (_plan, observations, expected) =>
    checkResult(observations, "gitHooksOf exact hook map under selective override", expected),
});
