import type { collectWorkspaceSettings } from "@r_masseater/msch-checks/build-workspace-settings";
import { listOf, sectionOf } from "@r_masseater/msch-workspace/merge-value";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option, Record as Rec, Struct, pipe } from "effect";
import type { Effect } from "effect";
import { constantFrom, record } from "fast-check";
import type { UserConfig } from "vite-plus";

import { expectations, weakeningsOf } from "#/config-weakenings/index.ts";
import type { FinalConfig } from "#/config-weakenings/index.ts";
import type { CargoInputs } from "#/repository-tasks/index.ts";

import { assembledFrom } from "./repository-config.ts";
import type { DerivedOptions } from "./repository-run.ts";

type WorkspaceSettings = Effect.Success<ReturnType<typeof collectWorkspaceSettings>>;

const configOf = (options: Parameters<typeof assembledFrom>[0]): UserConfig =>
  assembledFrom(options).config;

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
  "relax-everywhere",
  "loosen-core-rule",
  "loosen-bare-rule",
  "loosen-aliased-rule",
  "loosen-built-override",
  "turn-on-rule",
  "append-rule",
];

/** @hime5 msch.test.config-weakenings.expected-lint-map */
const EXPECTED_LINT_ANCHORS: Readonly<Record<string, readonly string[]>> = {
  "disable-rule": ["eslint/no-console", "lint"],
  "relax-everywhere": ["import/no-default-export", "lint"],
  "loosen-core-rule": ["eslint/max-depth", "lint"],
  "loosen-bare-rule": ["max-depth", "lint"],
  "loosen-aliased-rule": ["@typescript-eslint/array-type", "lint"],
  "loosen-built-override": ["msch-lint/wiring-only-commands", "lint"],
};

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
  "omit-fallow-skills",
  "drop-dependencies",
  "loosen-comments",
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
  "omit-fallow-skills": ["fallow", "skills"],
  "drop-dependencies": ["dependencies"],
  "loosen-comments": ["msch"],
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
    overrides: [{ files: ["apps/web/src/**"], rules: { "msch-lint/worker-logpush": "error" } }],
    oracles: [],
    publicEntries: ["libs/kit/src/index.ts"],
    deployEntries: [],
    siteEntries: [],
    launchedEntries: [],
    alchemyRuntimeClasses: [],
    mods: ["plugins/a/mods/**/*.{ts,tsx}"],
  },
  members: ["apps/web", "libs/kit"],
  plugins: [],
  packagedPlugins: [],
  crates: [],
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
  manifests: Option.none(),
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

/** @hime5 msch.test.config-weakenings.additions */
const ADDITIONS = assembledFrom(DERIVED).additions;

const anchorsAgainst = (
  config: FinalConfig,
  built: Option.Option<FinalConfig>,
): readonly string[] =>
  pipe(
    weakeningsOf({ ...expectations(), ...ADDITIONS, built })(config),
    Arr.map(({ anchor }) => anchor),
  );

const anchorsFor = (config: FinalConfig, built: FinalConfig): readonly string[] =>
  anchorsAgainst(config, Option.some(built));

const withHooks = (
  built: ReturnType<typeof configOf>,
  hooks: Readonly<Record<string, readonly string[]>>,
): FinalConfig => ({ ...built, gitHooks: { ...built.gitHooks, ...hooks } });

const mutateLint = (built: ReturnType<typeof configOf>, kind: string): FinalConfig => {
  const lint = present(built.lint);
  const overrides = present(lint.overrides);
  const overriding = (files: string, rules: object): FinalConfig => ({
    ...built,
    lint: { ...lint, overrides: [...overrides, { files: [files], rules }] },
  });
  const mutations: Readonly<Record<string, FinalConfig>> = {
    "lower-category": {
      ...built,
      lint: { ...lint, categories: { ...lint.categories, pedantic: "off" } },
    },
    "clear-ignores": { ...built, lint: { ...lint, ignorePatterns: [] } },
    "drop-override": { ...built, lint: { ...lint, overrides: Arr.drop(overrides, ONE) } },
    "omit-lint": Struct.omit(built, ["lint"]),
    "disable-rule": overriding("**/*.ts", { "eslint/no-console": "off" }),
    "relax-everywhere": overriding("**", { "import/no-default-export": "off" }),
    "loosen-core-rule": overriding("**", { "eslint/max-depth": ["error", { max: 100 }] }),
    "loosen-bare-rule": overriding("**", { "max-depth": ["error", { max: 100 }] }),
    "loosen-aliased-rule": overriding("**", {
      "@typescript-eslint/array-type": ["error", { default: "generic" }],
    }),
    "loosen-built-override": overriding("**/bin/**", {
      "msch-lint/wiring-only-commands": ["error", { max: 100 }],
    }),
    "turn-on-rule": overriding("**", { "eslint/sort-keys": ["error", "asc"] }),
    "append-rule": overriding("**/*.ts", { "msch-lint/db-writes-in-writers": "error" }),
  };
  return Option.getOrElse(Rec.get(mutations, kind), (): FinalConfig => built);
};

const mutateSection = (built: ReturnType<typeof configOf>, kind: string): typeof built => {
  const test = present(built.test);
  const mutations: Readonly<Record<string, typeof built>> = {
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
    "omit-fallow-skills": Struct.omit(built, ["fallow", "skills"]),
    "drop-dependencies": { ...built, dependencies: {} },
    "loosen-comments": { ...built, msch: { workspaceGroups: ["songs"] } },
  };
  return Option.getOrElse(Rec.get(mutations, kind), () => built);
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

const anchorsGiven = (lint: NonNullable<DerivedOptions["given"]["lint"]>): readonly string[] => {
  const config = configOf({ ...DERIVED, given: { lint } });
  return anchorsFor(config, config);
};

oracleProperty({
  id: "msch.config-weakenings.lint-and-sections",
  owns: ["src/config-weakenings/index.ts#weakeningsOf"],
  law: {
    statement:
      "weakeningsOf reports no weakenings on an unmodified defineConfig output that relaxes the rules of a mod, flags a missing defineConfig call, detects every lint, section, task, and gitHooks weakening and a rule that the given lint.rules turn off or loosen, and accepts additive test projects, untrackedEnv and a rule that msch leaves off.",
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
    lintAnchors: Option.getOrElse(
      Rec.get(EXPECTED_LINT_ANCHORS, plan.lintMutation),
      (): readonly string[] => ["lint"],
    ),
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
    loosenedRuleAnchors: ["eslint/complexity"],
    turnedOnRuleAnchors: [],
  }),
  driver: (plan, observe) => {
    const built = buildFixture();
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
    observe("result", {
      unmodified: anchorsFor(built, built),
      notBuilt: anchorsAgainst(built, Option.none()),
      lintAnchors: anchorsFor(mutateLint(built, plan.lintMutation), built),
      sectionAnchors: anchorsFor(mutateSection(built, plan.sectionMutation), built),
      taskAnchors: anchorsFor(mutateTask(built, plan.taskMutation), built),
      droppedHookAnchors: anchorsFor(droppedHooks, droppedHooks),
      wrappedHookAnchors: anchorsFor(wrappedHooks, wrappedHooks),
      bypassedHookAnchors: anchorsFor(bypassedHooks, bypassedHooks),
      disabledRuleAnchors: anchorsGiven({ rules: { "eslint/no-console": "off" } }),
      loosenedRuleAnchors: anchorsGiven({
        rules: { "eslint/complexity": ["error", { max: 1000 }] },
      }),
      turnedOnRuleAnchors: anchorsGiven({ rules: { "eslint/sort-keys": ["error", "asc"] } }),
    });
  },
  check: (_plan, observations, expected) =>
    checkResult(observations, "config weakening detection across sections and tasks", expected),
});
