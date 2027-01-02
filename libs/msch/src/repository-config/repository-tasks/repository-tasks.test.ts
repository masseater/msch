import type { collectWorkspaceSettings } from "@r_masseater/msch-checks/build-workspace-settings";
import { INSTALLED_LOCK_FILE, USAGE_SPOOL } from "@r_masseater/msch-vocabulary";
import { listOf } from "@r_masseater/msch-workspace/merge-value";
import { matcher } from "@r_masseater/quinvaro/glob";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option, Order, Predicate, Record as Rec, String as Str, pipe } from "effect";
import type { Effect } from "effect";
import { boolean, constantFrom, record, subarray, uniqueArray } from "fast-check";

import { SKILL_LINKS, UNTRACKED_ENV } from "#/repository-config/unit-tasks/index.ts";
import type { Tasks } from "#/repository-config/unit-tasks/index.ts";

import type { CargoOptions } from "./optional-tasks.ts";
import { tasksOf } from "./repository-tasks.ts";
import type { TaskOptions } from "./repository-tasks.ts";

type WorkspaceSettings = Effect.Success<ReturnType<typeof collectWorkspaceSettings>>;

/** @hime5 msch.test.repository-tasks.runs */
const RUNS = 100;

/** @hime5 msch.test.repository-tasks.vacant */
const VACANT = 0;

/** @hime5 msch.test.repository-tasks.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.repository-tasks.exclusion-mark-width */
const EXCLUSION_MARK_WIDTH = 1;

/** @hime5 msch.test.repository-tasks.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.repository-tasks.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2281 Section 4";

/** @hime5 msch.test.repository-tasks.unit-names */
const UNIT_NAMES: readonly string[] = [".", "libs/app", "libs/kit", "apps/web"];

/** @hime5 msch.test.repository-tasks.package-name-prefix */
const PACKAGE_NAME_PREFIX = "@test/";

/** @hime5 msch.test.repository-tasks.package-dirs */
const PACKAGE_DIRS: readonly string[] = ["libs/app", "libs/kit", "libs/core"];

/** @hime5 msch.test.repository-tasks.core-checks */
const CORE_CHECKS: readonly string[] = [
  "check",
  "fmt",
  "hime5",
  "h56m",
  "dependencyRules",
  "commitlint",
  "textlint",
  "fallow",
  "attw",
  "msch",
  "history",
  "audit",
  "deprecations",
  "y8",
  "bannedFiles",
  "wism",
  "fu4",
  "published",
  "compat",
  "tree-shaking",
];

/** @hime5 msch.test.repository-tasks.built-outputs */
const BUILT_OUTPUTS = "**/dist";

/** @hime5 msch.test.repository-tasks.ignored-globs */
const IGNORED_GLOBS: readonly string[] = [
  BUILT_OUTPUTS,
  "**/generated",
  "libs/app/gen",
  "target",
  "**/node_modules",
  "node_modules",
];

/** @hime5 msch.test.repository-tasks.contents */
const CONTENTS = "/**";

/** @hime5 msch.test.repository-tasks.tracked-tasks */
const TRACKED_TASKS: readonly string[] = ["entries", "msch", "test"];

/** @hime5 msch.test.repository-tasks.changed-run-mark */
const CHANGED_RUN_MARK = "node_modules/.msch/changed-run";

/** @hime5 msch.test.repository-tasks.judging-by-entries */
const JUDGING_BY_ENTRIES: readonly string[] = ["fallow", "msch"];

/** @hime5 msch.test.repository-tasks.units-arb */
const unitsArb = uniqueArray(constantFrom(...UNIT_NAMES));

/** @hime5 msch.test.repository-tasks.packages-arb */
const packagesArb = uniqueArray(constantFrom(...PACKAGE_DIRS));

/** @hime5 msch.test.repository-tasks.ignored-arb */
const ignoredArb = uniqueArray(constantFrom(...IGNORED_GLOBS));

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

const excluded = (pattern: string): WorkspaceSettings["ignoredDirectories"][number] => ({
  pattern: `!${pattern}`,
  base: "workspace",
});

const workspaceFixture = (
  verifyTasks: readonly string[],
  ignored: readonly string[] = [],
): WorkspaceSettings => ({
  lint: {
    oracles: [],
    publicEntries: [],
    deployEntries: [],
    siteEntries: [],
    launchedEntries: [],
    alchemyRuntimeClasses: [],
    mods: [],
  },
  members: ["libs/kit"],
  plugins: [],
  packagedPlugins: [],
  crates: [],
  ignoredDirectories: pipe(
    ignored,
    Arr.flatMap((glob) => [excluded(glob), excluded(`${glob}${CONTENTS}`)]),
  ),
  testProjects: [{ root: "libs/kit", test: { name: "libs/kit" } }],
  tasks: { verify: verifyTasks, test: [], native: [] },
  ploverPlugin: Option.none(),
  indexSkill: Option.none(),
  files: [],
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
      "entries",
      ...unitChecks,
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
  readonly ignored?: readonly string[];
  readonly untested?: readonly string[];
}): Tasks => {
  const cargoOptions: CargoOptions = {
    inputs: [{ pattern: "libs/**", base: "workspace" }],
    untested: plan.untested ?? [],
  };
  const packageUnits = packageUnitsFor(plan.packages);
  const units = pipe(plan.nonEmptyUnits, Arr.map(unitOf));
  if (plan.includeEmptyUnit) {
    units.push({ name: "empty", paths: [] });
  }
  const usage = Option.liftPredicate({ endpoint: "https://usage.example" }, () => plan.hasUsage);
  const cargo = Option.liftPredicate(cargoOptions, () => plan.hasCargo);
  return tasksOf({
    workspace: workspaceFixture(optionalList(plan.hasExtraVerify, ["custom-verify"]), plan.ignored),
    added: [],
    usage,
    cargo,
    units,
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
    manifests: Option.none(),
  });
};

const judgingByEntriesIn = (units: readonly string[]): readonly string[] =>
  Arr.sort(
    [
      ...JUDGING_BY_ENTRIES,
      ...pipe(
        units,
        Arr.map((name) => `check:${name}`),
      ),
    ],
    Order.String,
  );

const commandsOf = (tasks: Tasks, name: string): readonly unknown[] => {
  const task = tasks[name];
  if (Predicate.isObject(task) && "command" in task) {
    return listOf(task.command);
  }
  return [];
};

const waitingFor = (tasks: Tasks, awaited: string): readonly string[] =>
  Arr.sort(
    pipe(
      Rec.keys(tasks),
      Arr.filter((name) => Arr.contains(dependsOnOf(tasks, name), awaited)),
    ),
    Order.String,
  );

oracleProperty({
  id: "msch.repository-tasks.verify-dag-reachability",
  owns: ["src/repository-config/repository-tasks/repository-tasks.ts#tasksOf"],
  law: {
    statement:
      "The exact set of tasks topologically reachable from root verify equals verify plus core checks, non-empty check units, the entries task, attw reaching the build of every published package, compat units outside CI, tree-shaking units each reaching only the build of its own package, optional cargo/usage, and custom workspace verify tasks, with zero cycles, no empty unit task, the entries task before fallow, msch and every check unit, which judge by the entries that it records, test waiting for no check, so that CI can run the tests beside the checks instead of after them, msch metered iff usage is configured, and the root test task runs Vitest iff some project is tested from the root, so that a repository whose every workspace tests itself still has a root test task that passes, and ci, but not verify, runs the tests of each crate workspace that has no cargo-test task of its own.",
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
      untested: subarray(["libs/core", "libs/gpu"]),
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
    cargoTests: pipe(
      plan.untested,
      Arr.filter(() => plan.hasCargo),
      Arr.map(
        (directory) =>
          `cargo nextest run --manifest-path ${directory}/Cargo.toml --locked --no-tests=pass`,
      ),
    ),
    ciTestsCargo: plan.hasCargo && plan.untested.length > VACANT,
    usageDefined: plan.hasUsage,
    mschMetered: plan.hasUsage,
    testWaitsForChecks: false,
    emptyUnitDefined: false,
    testRunsVitest: plan.rootTests,
    waitingForEntries: judgingByEntriesIn(plan.nonEmptyUnits),
  }),
  driver: (plan, observe) => {
    const tasks = buildTasksForPlan(plan);
    const dag = analyzeDag(tasks, "verify");
    observe("result", {
      hasCycle: dag.hasCycle,
      reachable: dag.reachable,
      cargoDefined: Rec.has(tasks, "cargo"),
      cargoTests: commandsOf(tasks, "cargo-test"),
      ciTestsCargo: Arr.contains(dependsOnOf(tasks, "ci"), "cargo-test"),
      usageDefined: Rec.has(tasks, "usage"),
      mschMetered: Str.includes("USAGE_METER_SPOOL=")(commandOfTask(tasks, "msch")),
      testWaitsForChecks: pipe(
        analyzeDag(tasks, "test").reachable,
        Arr.some((task) => task === "check" || task === "msch"),
      ),
      emptyUnitDefined: Rec.has(tasks, "check:empty"),
      testRunsVitest: Str.includes("vp test run")(commandOfTask(tasks, "test")),
      waitingForEntries: waitingFor(tasks, "entries"),
    });
  },
  check: (_plan, observations, expected) =>
    checkResult(observations, "verify task DAG exact reachability and acyclicity", expected),
});

/** @hime5 msch.test.repository-tasks.required-lint-exclusions */
const REQUIRED_LINT_EXCLUSIONS: readonly string[] = [
  `!${USAGE_SPOOL}`,
  `!${USAGE_SPOOL}/**`,
  `!${CHANGED_RUN_MARK}`,
  "!**/node_modules/.cache/**",
  "!.git/**",
  ...SKILL_LINKS,
];

/** @hime5 msch.test.repository-tasks.daily */
const DAILY = `GH_TOKEN="\${GITHUB_APP_TOKEN:-$GH_TOKEN}" msch audit`;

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
  Arr.isArray(cache["output"]) && cache["output"].length === VACANT;

const hasUntrackedEnv = (cache: Readonly<Record<string, unknown>>): boolean =>
  Arr.isArray(cache["untrackedEnv"]) &&
  Arr.join(pipe(cache["untrackedEnv"], Arr.filter(Predicate.isString)), "|") ===
    Arr.join(UNTRACKED_ENV, "|");

const isUncached = (task: unknown): boolean => Predicate.isObject(task) && task["cache"] === false;

const linterCacheValid = (tasks: Tasks, name: string): boolean =>
  Option.exists(
    taskCacheOf(tasks, name),
    (cache) =>
      hasAutoInput(cache) &&
      hasRequiredExclusions(cache) &&
      hasEmptyOutput(cache) &&
      hasUntrackedEnv(cache),
  );

const isMarked = (cache: Readonly<Record<string, unknown>>): boolean =>
  Arr.isArray(cache["input"]) && Arr.contains(cache["input"], CHANGED_RUN_MARK);

const markedIn = (tasks: Tasks): readonly string[] =>
  pipe(
    Rec.keys(tasks),
    Arr.filter((name) => Option.exists(taskCacheOf(tasks, name), isMarked)),
  );

oracleProperty({
  id: "msch.repository-tasks.lint-caches-and-daily-audit",
  owns: ["src/repository-config/repository-tasks/repository-tasks.ts#tasksOf"],
  law: {
    statement:
      "tasksOf enables task caching on fmt, msch, y8, wism, and fu4 with auto inputs, usage spool, nested cache, .git, and skill link exclusions, empty outputs, and UNTRACKED_ENV, never makes msch wait for check, leaves the comparison with the Git history, which is no input, to an uncached history task, and gives the root test task alone the mark that msch changed rewrites at every run as an input, which the checks leave out because a fresh checkout that gets their stored passes has none, while daily audits the repository with the token of the broker when there is one. In a repository without workflow or action files, fu4 is an empty task, because fu4 fails when it finds no file.",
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
    fmtCached: true,
    mschCached: true,
    mschIndependentOfCheck: true,
    mschLeavesHistoryOut: true,
    historyCached: false,
    markedTasks: ["test"],
    y8Cached: true,
    wismCached: true,
    fu4Cached: plan.workflows,
    dailyAudits: true,
  }),
  driver: (plan, observe) => {
    const tasks = buildTasksForPlan({ ...plan, rootTests: true });
    observe("result", {
      fmtCached: linterCacheValid(tasks, "fmt"),
      mschCached: linterCacheValid(tasks, "msch"),
      mschIndependentOfCheck: !Arr.contains(dependsOnOf(tasks, "msch"), "check"),
      mschLeavesHistoryOut: Str.endsWith("msch --no-history")(commandOfTask(tasks, "msch")),
      historyCached: !isUncached(tasks["history"]),
      markedTasks: markedIn(tasks),
      y8Cached: linterCacheValid(tasks, "y8"),
      wismCached: linterCacheValid(tasks, "wism"),
      fu4Cached: linterCacheValid(tasks, "fu4"),
      dailyAudits: commandOfTask(tasks, "daily") === DAILY,
    });
  },
  check: (_plan, observations, expected) =>
    checkResult(
      observations,
      "linter task caches, msch not waiting for check, and daily audits",
      expected,
    ),
});

const patternOf = (entry: unknown): readonly string[] => {
  if (Predicate.isObject(entry) && Predicate.isString(entry["pattern"])) {
    return [entry["pattern"]];
  }
  return [];
};

const patternsIn = (cache: Readonly<Record<string, unknown>>): readonly string[] => {
  if (Arr.isArray(cache["input"])) {
    return pipe(cache["input"], Arr.flatMap(patternOf));
  }
  return [];
};

const inputPatternsOf = (tasks: Tasks, name: string): readonly string[] =>
  pipe(taskCacheOf(tasks, name), Option.toArray, Arr.flatMap(patternsIn));

const isTracked =
  (tasks: Tasks) =>
  (name: string): boolean =>
    Option.exists(taskCacheOf(tasks, name), hasAutoInput);

const trackedIn = (tasks: Tasks): readonly string[] =>
  pipe(analyzeDag(tasks, "verify").reachable, Arr.filter(isTracked(tasks)));

const seesInstalls = (cache: Readonly<Record<string, unknown>>): boolean =>
  Arr.isArray(cache["input"]) && Arr.contains(cache["input"], INSTALLED_LOCK_FILE);

const blindToInstallsIn = (tasks: Tasks): readonly string[] =>
  pipe(
    Rec.keys(tasks),
    Arr.filter(isTracked(tasks)),
    Arr.filter((name) => !Option.exists(taskCacheOf(tasks, name), seesInstalls)),
  );

const namedIn = (cache: Readonly<Record<string, unknown>>): readonly string[] => {
  if (Arr.isArray(cache["input"])) {
    return pipe(
      cache["input"],
      Arr.filter(Predicate.isString),
      Arr.filter((entry) => !Str.startsWith("!")(entry)),
    );
  }
  return [];
};

const leftOutIn = (cache: Readonly<Record<string, unknown>>): readonly string[] => {
  if (Arr.isArray(cache["input"])) {
    return pipe(
      [...pipe(cache["input"], Arr.filter(Predicate.isString)), ...patternsIn(cache)],
      Arr.filter(Str.startsWith("!")),
      Arr.map(Str.slice(EXCLUSION_MARK_WIDTH)),
    );
  }
  return [];
};

const hiddenBy = (cache: Readonly<Record<string, unknown>>): readonly string[] => {
  const isLeftOut = matcher(leftOutIn(cache));
  return pipe(namedIn(cache), Arr.filter(isLeftOut));
};

const hiddenIn = (tasks: Tasks): readonly string[] =>
  pipe(
    Rec.keys(tasks),
    Arr.flatMap((name) => Option.toArray(taskCacheOf(tasks, name))),
    Arr.flatMap(hiddenBy),
    Arr.dedupe,
  );

const leavesOut = (tasks: Tasks, name: string, patterns: readonly string[]): readonly string[] => {
  const declared = inputPatternsOf(tasks, name);
  return pipe(
    patterns,
    Arr.map((pattern) => `!${pattern}`),
    Arr.filter((pattern) => Arr.contains(declared, pattern)),
  );
};

const packersOf = (packages: readonly string[]): readonly string[] =>
  optionalList(Arr.isReadonlyArrayNonEmpty(packages), [
    "attw",
    ...pipe(
      Arr.sort(packages, Order.String),
      Arr.map((directory) => `compat:${directory}`),
    ),
  ]);

oracleProperty({
  id: "msch.repository-tasks.ignored-files-stay-inputs",
  owns: ["src/repository-config/repository-tasks/repository-tasks.ts#tasksOf"],
  law: {
    statement:
      "Every task of verify that has its inputs tracked keeps the files that it reads in an ignored directory among them, so that a check whose verdict came from generated code runs again when that code changes. It leaves the names of those directories out of the listings, so that a build that adds one runs nothing again, except for the built outputs of the tasks that pack them. Every tracked task, the root test task too, names the lockfile of the installed packages, because the dist of those packages is left out and the lockfile of the repository can be ahead of the last install. No task leaves out a file that it names, whatever the .gitignore calls node_modules, because Vite Task lets an exclusion win over a name.",
    authority: AUTHORITY,
    limits: "Evaluated on the declared patterns; the boundary test of the cached tasks runs one.",
  },
  histories: {
    arbitrary: record({
      nonEmptyUnits: unitsArb,
      packages: packagesArb,
      workflows: boolean(),
      ignored: ignoredArb,
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: ({ ignored, packages }) => ({
    tracked: TRACKED_TASKS,
    blindToInstalls: [],
    hidden: [],
    leavingFilesOut: [],
    listingNames: optionalList(Arr.contains(ignored, BUILT_OUTPUTS), packersOf(packages)),
  }),
  driver: (plan, observe) => {
    const tasks = buildTasksForPlan({
      ...plan,
      includeEmptyUnit: false,
      inCi: false,
      hasCargo: false,
      hasUsage: false,
      hasExtraVerify: false,
      rootTests: true,
    });
    const tracked = trackedIn(tasks);
    const hasTrackedInputs = isTracked(tasks);
    const contents = pipe(
      plan.ignored,
      Arr.map((glob) => `${glob}${CONTENTS}`),
    );
    observe("result", {
      tracked: pipe(TRACKED_TASKS, Arr.filter(hasTrackedInputs)),
      blindToInstalls: blindToInstallsIn(tasks),
      hidden: hiddenIn(tasks),
      leavingFilesOut: pipe(
        tracked,
        Arr.filter((name) => leavesOut(tasks, name, contents).length > VACANT),
      ),
      listingNames: pipe(
        tracked,
        Arr.filter((name) => leavesOut(tasks, name, plan.ignored).length < plan.ignored.length),
      ),
    });
  },
  check: (_plan, observations, expected) =>
    checkResult(observations, "ignored files that a check read stay in its key", expected),
});
