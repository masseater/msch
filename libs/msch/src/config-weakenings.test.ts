import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option, Record as Rec, Struct, pipe } from "effect";
import { constantFrom, record } from "fast-check";

import type { WorkspaceSettings } from "#/build-workspace-settings/index.ts";

import { listOf, sectionOf } from "./config-sections.ts";
import type { Expectations, FinalConfig } from "./config-sections.ts";
import { weakeningsOf } from "./config-weakenings.ts";
import { GIT_HOOKS } from "./git-hooks.ts";
import type { CargoInputs } from "./optional-tasks.ts";
import { configOf } from "./repository-config.ts";
import type { DerivedOptions } from "./repository-run.ts";

/** @hime5 msch.test.config-weakenings.runs */
const RUNS = 100;

/** @hime5 msch.test.config-weakenings.one */
const ONE = 1;

/** @hime5 msch.test.config-weakenings.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 msch.test.config-weakenings.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2281 Section 4";

/** @hime5 msch.test.config-weakenings.lint-mutations */
const LINT_MUTATIONS: readonly string[] = [
  "lower-category",
  "clear-ignores",
  "drop-override",
  "omit-lint",
  "disable-rule",
  "append-rule",
];

/** @hime5 msch.test.config-weakenings.section-mutations */
const SECTION_MUTATIONS: readonly string[] = [
  "textlint-directives",
  "y8-extends",
  "omit-wism-deps",
  "replace-commitlint-fu4",
  "drop-test-projects",
  "disable-pass-with-no-tests",
  "drop-stable-shards",
  "add-test-project",
];

/** @hime5 msch.test.config-weakenings.task-mutations */
const TASK_MUTATIONS: readonly string[] = [
  "disable-cache",
  "mutate-wism-cache",
  "mutate-daily",
  "shrink-verify",
  "verify-includes-test",
  "test-untracked-env",
];

/** @hime5 msch.test.config-weakenings.expected-section-map */
const EXPECTED_SECTION_ANCHORS: Readonly<Record<string, readonly string[]>> = {
  "textlint-directives": ["textlint"],
  "y8-extends": ["y8"],
  "omit-wism-deps": ["dependencyRules", "wism"],
  "replace-commitlint-fu4": ["commitlint", "fu4"],
  "drop-test-projects": ["test"],
  "disable-pass-with-no-tests": ["passWithNoTests"],
  "drop-stable-shards": ["sequencer"],
  "add-test-project": [],
};

/** @hime5 msch.test.config-weakenings.expected-task-map */
const EXPECTED_TASK_ANCHORS: Readonly<Record<string, readonly string[]>> = {
  "disable-cache": ["run"],
  "mutate-wism-cache": ["wism"],
  "mutate-daily": ["daily"],
  "shrink-verify": ["verify"],
  "verify-includes-test": ["verify"],
  "test-untracked-env": [],
};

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

const present = <Value>(value: Value | undefined): Value =>
  Option.getOrThrowWith(
    Option.fromUndefinedOr(value),
    () => new Error("defineConfig left out a section"),
  );

/** @hime5 msch.test.config-weakenings.workspace */
const WORKSPACE: WorkspaceSettings = {
  lint: {
    overrides: [
      { files: ["apps/web/src/**"], rules: { "msch-lint/traced-elysia": "error" } },
      { files: ["plugins/a/mods/**/*.{ts,tsx}"], rules: { "msch-lint/get-or-insert": "off" } },
    ],
    oracles: [],
    shadcnUi: ["apps/web/src/shared/ui/**"],
    publicEntries: ["libs/kit/src/index.ts"],
    deployEntries: [],
    siteEntries: [],
    launchedEntries: [],
    alchemyRuntimeClasses: [],
  },
  members: ["apps/web", "libs/kit"],
  plugins: [],
  ignoredDirectories: [],
  testProjects: [{ root: "apps/web", test: { name: "apps/web" } }],
  tasks: { verify: [], test: [], native: [] },
  devDependencies: {},
  dependencies: {},
  indexSkill: Option.none(),
  fallow: [],
};

/** @hime5 msch.test.config-weakenings.derived */
const DERIVED: DerivedOptions = {
  cargo: Option.none<CargoInputs>(),
  units: [{ name: ".", paths: ["README.md"] }],
  compat: { workspaces: [], inCi: false },
  treeShaking: [],
  workflows: true,
  workspace: WORKSPACE,
  given: {},
};

const buildFixture = (): ReturnType<typeof configOf> =>
  configOf({
    ...DERIVED,
    given: {
      lint: {
        overrides: [{ files: ["apps/**"], rules: { "msch-lint/db-writes-in-writers": "error" } }],
      },
      textlint: {
        filters: { allowlist: { allow: ["超かぐや姫!"] } },
        rules: { prh: { rulePaths: ["./prh.yml"] } },
      },
      run: { tasks: { "db-check-all": "vp run -r db:check" } },
    },
  });

const anchorsFor = (config: FinalConfig, built: FinalConfig): readonly string[] => {
  const expectations: Expectations = {
    enabledRules: new Set(["eslint/no-console", "baseline-js/use-baseline"]),
    gitHooks: GIT_HOOKS,
    built: Option.some(built),
    fallowRepeats: [],
  };
  return pipe(
    weakeningsOf(expectations)(config),
    Arr.map(({ anchor }) => anchor),
  );
};

const withHooks = (
  built: ReturnType<typeof configOf>,
  hooks: Readonly<Record<string, readonly string[]>>,
): FinalConfig => ({ ...built, gitHooks: { ...built.gitHooks, ...hooks } });

const mutateLint = (built: ReturnType<typeof configOf>, kind: string): FinalConfig => {
  const lint = present(built.lint);
  const overrides = present(lint.overrides);
  const mutations: Readonly<Record<string, FinalConfig>> = {
    "lower-category": {
      ...built,
      lint: { ...lint, categories: { ...lint.categories, pedantic: "off" } },
    },
    "clear-ignores": { ...built, lint: { ...lint, ignorePatterns: [] } },
    "drop-override": { ...built, lint: { ...lint, overrides: Arr.drop(overrides, ONE) } },
    "omit-lint": Struct.omit(built, ["lint"]),
    "disable-rule": {
      ...built,
      lint: {
        ...lint,
        overrides: [...overrides, { files: ["**/*.ts"], rules: { "eslint/no-console": "off" } }],
      },
    },
    "append-rule": {
      ...built,
      lint: {
        ...lint,
        overrides: [
          ...overrides,
          { files: ["**/*.ts"], rules: { "msch-lint/db-writes-in-writers": "error" } },
        ],
      },
    },
  };
  return Option.getOrElse(Rec.get(mutations, kind), (): FinalConfig => built);
};

const mutateSection = (built: ReturnType<typeof configOf>, kind: string): FinalConfig => {
  const test = present(built.test);
  const mutations: Readonly<Record<string, FinalConfig>> = {
    "textlint-directives": {
      ...built,
      textlint: { ...present(built.textlint), reportUnusedDirectives: false },
    },
    "y8-extends": { ...built, y8: { ...present(built.y8), extends: [] } },
    "omit-wism-deps": Struct.omit(built, ["wism", "dependencyRules"]),
    "replace-commitlint-fu4": { ...built, commitlint: { extends: [] }, fu4: { extends: [] } },
    "drop-test-projects": { ...built, test: { ...test, projects: [] } },
    "disable-pass-with-no-tests": { ...built, test: { ...test, passWithNoTests: false } },
    "drop-stable-shards": { ...built, test: { ...test, sequence: {} } },
    "add-test-project": {
      ...built,
      test: { ...test, projects: [...present(test.projects), { test: { name: "actions" } }] },
    },
  };
  return Option.getOrElse(Rec.get(mutations, kind), (): FinalConfig => built);
};

const mutateTask = (built: ReturnType<typeof configOf>, kind: string): FinalConfig => {
  const run = present(built.run);
  const tasks = present(run.tasks);
  const withTask = (changed: object): FinalConfig => ({
    ...built,
    run: { ...run, tasks: { ...tasks, ...changed } },
  });
  const verify = sectionOf(tasks["verify"]);
  const testTask = sectionOf(tasks["test"]);
  const mutations: Readonly<Record<string, FinalConfig>> = {
    "disable-cache": { ...built, run: { ...run, cache: false } },
    "mutate-wism-cache": withTask({
      wism: { ...sectionOf(tasks["wism"]), cache: { input: [], output: [] } },
    }),
    "mutate-daily": withTask({ daily: { ...sectionOf(tasks["daily"]), command: "true" } }),
    "shrink-verify": withTask({ verify: { command: [], dependsOn: ["msch"] } }),
    "verify-includes-test": withTask({
      verify: { ...verify, dependsOn: [...listOf(verify["dependsOn"]), "test"] },
    }),
    "test-untracked-env": withTask({
      test: { ...testTask, cache: { ...sectionOf(testTask["cache"]), untrackedEnv: ["OTEL_*"] } },
    }),
  };
  return Option.getOrElse(Rec.get(mutations, kind), (): FinalConfig => built);
};

const expectedLintAnchors = (kind: string): readonly string[] => {
  if (kind === "disable-rule") {
    return ["eslint/no-console", "lint"];
  }
  return ["lint"];
};

oracleProperty({
  id: "msch.config-weakenings.lint-and-sections",
  owns: ["src/config-weakenings.ts#weakeningsOf"],
  law: {
    statement:
      "weakeningsOf reports no weakenings on an unmodified defineConfig output that relaxes the rules of a mod, flags a missing defineConfig call, detects every lint, section, task, and gitHooks weakening and a rule that the given lint.rules turn off, and accepts additive test projects and untrackedEnv.",
    authority: AUTHORITY,
    limits:
      "Evaluated across enumerated lint, section, and task mutations on a built repository config.",
  },
  histories: {
    arbitrary: record({
      lintMutation: constantFrom(...LINT_MUTATIONS),
      sectionMutation: constantFrom(...SECTION_MUTATIONS),
      taskMutation: constantFrom(...TASK_MUTATIONS),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    unmodified: [],
    notBuilt: ["defineConfig"],
    lintAnchors: expectedLintAnchors(plan.lintMutation),
    sectionAnchors: Option.getOrElse(
      Rec.get(EXPECTED_SECTION_ANCHORS, plan.sectionMutation),
      (): readonly string[] => [],
    ),
    taskAnchors: Option.getOrElse(
      Rec.get(EXPECTED_TASK_ANCHORS, plan.taskMutation),
      (): readonly string[] => [],
    ),
    droppedHookAnchors: ["gitHooks", "gitHooks"],
    wrappedHookAnchors: [],
    bypassedHookAnchors: ["gitHooks"],
    disabledRuleAnchors: ["eslint/no-console"],
  }),
  driver: (plan, observe) => {
    const built = buildFixture();
    const notBuilt = pipe(
      weakeningsOf({
        enabledRules: new Set(["eslint/no-console", "baseline-js/use-baseline"]),
        gitHooks: GIT_HOOKS,
        built: Option.none(),
        fallowRepeats: [],
      })(built),
      Arr.map(({ anchor }) => anchor),
    );
    const droppedHooks = withHooks(built, {
      "pre-push": ["vp exec msch --pre-push"],
      "commit-msg": [],
    });
    const wrappedHooks = configOf({
      ...DERIVED,
      given: { gitHooks: { "pre-push": ["vp exec msch verify ci"] } },
    });
    const bypassedHooks = withHooks(built, {
      "pre-push": ["vp exec msch --pre-push", "vp run ci"],
    });
    const disabledRule = configOf({
      ...DERIVED,
      given: { lint: { rules: { "eslint/no-console": "off" } } },
    });
    observe("result", {
      unmodified: anchorsFor(built, built),
      notBuilt,
      lintAnchors: anchorsFor(mutateLint(built, plan.lintMutation), built),
      sectionAnchors: anchorsFor(mutateSection(built, plan.sectionMutation), built),
      taskAnchors: anchorsFor(mutateTask(built, plan.taskMutation), built),
      droppedHookAnchors: anchorsFor(droppedHooks, droppedHooks),
      wrappedHookAnchors: anchorsFor(wrappedHooks, wrappedHooks),
      bypassedHookAnchors: anchorsFor(bypassedHooks, bypassedHooks),
      disabledRuleAnchors: anchorsFor(disabledRule, disabledRule),
    });
  },
  check: (_plan, observations, expected) =>
    checkResult(observations, "config weakening detection across sections and tasks", expected),
});
