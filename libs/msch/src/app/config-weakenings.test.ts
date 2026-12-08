import { Array as Arr, Option, Struct, pipe } from "effect";
import { describe, expect, it } from "vite-plus/test";

import type {
  AddedRulesValue,
  WorkspaceSettings,
} from "#/features/build-workspace-settings/index.ts";

import { listOf, sectionOf } from "./config-sections.ts";
import type { Expectations, FinalConfig } from "./config-sections.ts";
import { weakeningsOf } from "./config-weakenings.ts";
import { configOf } from "./repository-config.ts";
import type { CargoInputs } from "./repository-tasks.ts";
import { GIT_HOOKS } from "./repository-tasks.ts";

/**
 * Absent Rust crate inputs, so the reference config is built for a repository without Rust.
 * @hime5 msch.test.config-weakenings.no-cargo
 */
const NO_CARGO = Option.none<CargoInputs>();

/**
 * A sample repository layout with a web app and a library that the reference config is built from.
 * @hime5 msch.test.config-weakenings.workspace
 */
const WORKSPACE: WorkspaceSettings = {
  lint: {
    overrides: [{ files: ["apps/web/src/**"], rules: { "msch-lint/traced-elysia": "error" } }],
    shadcnUi: ["apps/web/src/shared/ui/**"],
    publicEntries: ["libs/kit/src/index.ts"],
    deployEntries: [],
    siteEntries: [],
  },
  members: ["apps/web", "libs/kit"],
  plugins: [],
  kinds: {},
  ignoredDirectories: [],
  testProjects: ["apps/web"],
  tasks: { verify: [], test: [], native: [] },
  devDependencies: {},
  dependencies: {},
  indexSkill: Option.none(),
  fallow: [],
};

/**
 * Reference config as repositoryConfig makes it, which each test alters to see what gets reported.
 * @hime5 msch.test.config-weakenings.built
 */
const built = configOf({
  cargo: NO_CARGO,
  workspace: WORKSPACE,
  overrides: [{ files: ["apps/**"], rules: { "msch-lint/db-writes-in-writers": "error" } }],
  textlint: { properNouns: ["超かぐや姫!"], rules: { prh: { rulePaths: ["./prh.yml"] } } },
  run: { tasks: { "db-check-all": "vp run -r db:check" } },
});

/**
 * What the checks compare against: the rules the preset enables, the git hooks msch installs and
 * the reference config.
 * @hime5 msch.test.config-weakenings.expected
 */
const EXPECTED: Expectations = {
  enabledRules: new Set(["eslint/no-console", "baseline-js/use-baseline"]),
  gitHooks: GIT_HOOKS,
  built: Option.some(built),
};

/**
 * Lists where each weakening found in a config points, compared against a given reference config.
 */
const anchorsOf = (config: FinalConfig, made: FinalConfig = built): readonly string[] =>
  pipe(
    weakeningsOf({ ...EXPECTED, built: Option.some(made) })(config),
    Arr.map(({ anchor }) => anchor),
  );

/**
 * Lists weakening anchors of a config checked against itself, so only lint and hook checks can
 * report.
 */
const ownAnchorsOf = (config: FinalConfig): readonly string[] => anchorsOf(config, config);

/** Unwraps a section the built config is expected to have and fails the test when it is missing. */
const present = <Value>(value: Value | undefined): Value =>
  Option.getOrThrowWith(
    Option.fromUndefinedOr(value),
    () => new Error("repositoryConfig left out a section"),
  );

/**
 * Lint section of the reference config.
 * @hime5 msch.test.config-weakenings.lint
 */
const lint = present(built.lint);

/**
 * Prose lint section of the reference config.
 * @hime5 msch.test.config-weakenings.textlint
 */
const textlint = present(built.textlint);

/**
 * Markdown lint section of the reference config.
 * @hime5 msch.test.config-weakenings.y8
 */
const y8 = present(built.y8);

/**
 * Task runner section of the reference config.
 * @hime5 msch.test.config-weakenings.run
 */
const run = present(built.run);

/**
 * Root tasks the reference config defines.
 * @hime5 msch.test.config-weakenings.tasks
 */
const tasks = present(run.tasks);

/**
 * Vitest section of the reference config.
 * @hime5 msch.test.config-weakenings.test
 */
const test = present(built.test);

/** Looks up one root task of the reference config as a plain record. */
const taskOf = (name: string): Readonly<Record<string, unknown>> => sectionOf(tasks[name]);

/**
 * Reference verify task, used to check that adding the tests to it is reported.
 * @hime5 msch.test.config-weakenings.verify-task
 */
const verify = taskOf("verify");

/**
 * Reference test task, whose cache settings the untracked env tests alter.
 * @hime5 msch.test.config-weakenings.test-task
 */
const testTask = taskOf("test");

/**
 * Lint overrides the preset contributes, which tests drop or append to.
 * @hime5 msch.test.config-weakenings.preset-overrides
 */
const presetOverrides = present(lint.overrides);

/**
 * Reference structure check task, whose cache a test replaces.
 * @hime5 msch.test.config-weakenings.wism-task
 */
const wism = taskOf("wism");

/**
 * Reference daily task, whose command a test replaces.
 * @hime5 msch.test.config-weakenings.daily-task
 */
const daily = taskOf("daily");

/**
 * Cache settings of the reference test task.
 * @hime5 msch.test.config-weakenings.test-cache
 */
const testCache = sectionOf(testTask["cache"]);

/**
 * Count of preset overrides dropped to show that removing one is reported.
 * @hime5 msch.test.config-weakenings.first
 */
const FIRST = 1;

/** Reference config with some lint settings replaced. */
const withLint = (changed: object): FinalConfig => ({ ...built, lint: { ...lint, ...changed } });

/** Reference config with some root tasks replaced. */
const withTasks = (changed: object): FinalConfig => ({
  ...built,
  run: { ...run, tasks: { ...tasks, ...changed } },
});

/** Reference config with an extra override for TypeScript files placed after the preset's. */
const appended = (rules: object): FinalConfig =>
  withLint({ overrides: [...presetOverrides, { files: ["**/*.ts"], rules }] });

/**
 * Config built from an override passed through repositoryConfig's options instead of added
 * afterwards.
 */
const withOverride = (rules: AddedRulesValue): FinalConfig =>
  configOf({ cargo: NO_CARGO, workspace: WORKSPACE, overrides: [{ files: ["**/*.ts"], rules }] });

/**
 * Findings for a config checked when vite.config.ts never called repositoryConfig.
 * @hime5 msch.test.config-weakenings.not-built
 */
const notBuilt = weakeningsOf({ ...EXPECTED, built: Option.none() })(built);

describe("weakeningsOf on the lint section after repositoryConfig", () => {
  it("finds nothing in the config repositoryConfig builds", () => {
    expect(anchorsOf(built)).toStrictEqual([]);
  });

  it("finds a vite.config.ts that does not call repositoryConfig", () => {
    expect(
      pipe(
        notBuilt,
        Arr.map(({ anchor }) => anchor),
      ),
    ).toStrictEqual(["defineConfig"]);
  });

  it("finds a lint section with a lowered category, files taken out or a preset override dropped", () => {
    const dropped = pipe(presetOverrides, Arr.drop(FIRST));

    expect([
      anchorsOf(withLint({ categories: { ...lint.categories, pedantic: "off" } })),
      anchorsOf(withLint({ ignorePatterns: [] })),
      anchorsOf(withLint({ overrides: dropped })),
      anchorsOf(Struct.omit(built, ["lint"])),
    ]).toStrictEqual([["lint"], ["lint"], ["lint"], ["lint"]]);
  });

  it("finds an override added after repositoryConfig, and names the rule it turns off", () => {
    expect([
      anchorsOf(appended({ "eslint/no-console": "off" })),
      anchorsOf(appended({ "msch-lint/db-writes-in-writers": "error" })),
    ]).toStrictEqual([["eslint/no-console", "lint"], ["lint"]]);
  });
});

describe("weakeningsOf on the other sections after repositoryConfig", () => {
  it("finds text and Markdown settings changed after repositoryConfig", () => {
    expect([
      anchorsOf({ ...built, textlint: { ...textlint, reportUnusedDirectives: false } }),
      anchorsOf({
        ...built,
        textlint: { ...textlint, filters: { allowlist: { allow: ["/.*/"] } } },
      }),
      anchorsOf({ ...built, y8: { ...y8, extends: [] } }),
      anchorsOf({ ...built, y8: { ...y8, rules: { MD013: "off" } } }),
    ]).toStrictEqual([["textlint"], ["textlint"], ["y8"], ["y8"]]);
  });

  it("finds the structure, dependency, secret, commit, workflow and format settings replaced or left out", () => {
    expect([
      anchorsOf(Struct.omit(built, ["wism", "dependencyRules"])),
      anchorsOf({
        ...built,
        dependencyRules: { ...built.dependencyRules, banned: {} },
        h56m: { ...built.h56m, filter: "true" },
      }),
      anchorsOf({
        ...built,
        commitlint: { extends: [] },
        fu4: { extends: [] },
        staged: { "*": "true" },
        fmt: {},
      }),
    ]).toStrictEqual([
      ["dependencyRules", "wism"],
      ["dependencyRules", "h56m"],
      ["commitlint", "fu4", "staged", "fmt"],
    ]);
  });

  it("finds a test project dropped and accepts projects and settings added after it", () => {
    expect([
      anchorsOf({ ...built, test: { ...test, projects: [] } }),
      anchorsOf({ ...built, test: { ...test, passWithNoTests: false } }),
      anchorsOf({
        ...built,
        test: {
          ...test,
          projects: [...present(test.projects), { test: { name: "actions" } }],
          experimental: { openTelemetry: { enabled: true } },
        },
      }),
    ]).toStrictEqual([["test"], ["passWithNoTests"], []]);
  });
});

describe("weakeningsOf on the tasks after repositoryConfig", () => {
  it("finds tasks whose command, cache or dependencies changed", () => {
    expect([
      anchorsOf({ ...built, run: { ...run, cache: false } }),
      anchorsOf(withTasks({ wism: { ...wism, cache: { input: [], output: [] } } })),
      anchorsOf(withTasks({ daily: { ...daily, command: "true" } })),
      anchorsOf(withTasks({ verify: { command: [], dependsOn: ["msch"] } })),
      anchorsOf(withTasks({ "db-check-all": { command: "true" } })),
    ]).toStrictEqual([["run"], ["wism"], ["daily"], ["verify"], ["db-check-all"]]);
  });

  it("finds a verify task that runs the tests", () => {
    const dependsOn = [...listOf(verify["dependsOn"]), "test"];

    expect(anchorsOf(withTasks({ verify: { ...verify, dependsOn } }))).toStrictEqual(["verify"]);
  });

  it("accepts environment variables kept out of a task's cache key", () => {
    expect(
      anchorsOf(
        withTasks({ test: { ...testTask, cache: { input: [], untrackedEnv: ["OTEL_*"] } } }),
      ),
    ).toStrictEqual(["test"]);
    expect(
      anchorsOf(
        withTasks({
          test: {
            ...testTask,
            cache: { ...testCache, untrackedEnv: ["OTEL_*"] },
          },
        }),
      ),
    ).toStrictEqual([]);
  });
});

describe("weakeningsOf on the options of repositoryConfig", () => {
  it("finds an override that changes a preset rule's options", () => {
    expect(
      ownAnchorsOf(withOverride({ "baseline-js/use-baseline": ["error", { available: "newly" }] })),
    ).toStrictEqual(["baseline-js/use-baseline"]);
  });

  it("accepts an override that only adds a rule the preset does not enable", () => {
    expect(
      ownAnchorsOf(
        withOverride({ "msch-lint/db-writes-in-writers": ["error", { writers: ["x"] }] }),
      ),
    ).toStrictEqual([]);
  });

  it("accepts metered tasks, commit subject scripts and article stores", () => {
    expect([
      ownAnchorsOf(
        configOf({
          cargo: NO_CARGO,
          workspace: WORKSPACE,
          usage: { endpoint: "https://usage.example" },
        }),
      ),
      ownAnchorsOf(
        configOf({ cargo: NO_CARGO, workspace: WORKSPACE, commit: { subjectScripts: ["Han"] } }),
      ),
      ownAnchorsOf(
        configOf({
          cargo: NO_CARGO,
          workspace: WORKSPACE,
          textlint: { sources: [{ files: ["apps/zenn/articles/**/*.md"], plugins: {} }] },
        }),
      ),
    ]).toStrictEqual([[], [], []]);
  });
});

describe("weakeningsOf on the git hooks repositoryConfig builds", () => {
  it("finds a hook that drops a command msch puts there", () => {
    expect(
      ownAnchorsOf(
        configOf({
          cargo: NO_CARGO,
          workspace: WORKSPACE,
          gitHooks: { "pre-push": ["vp exec msch --pre-push"], "commit-msg": [] },
        }),
      ),
    ).toStrictEqual(["gitHooks", "gitHooks"]);
  });

  it("accepts hooks that wrap msch's commands or run a task that runs verify", () => {
    expect(
      ownAnchorsOf(
        configOf({
          cargo: NO_CARGO,
          workspace: WORKSPACE,
          gitHooks: {
            "pre-commit": [
              "vp exec lap staged -- env GOMEMLIMIT=4GiB vp staged",
              "vp exec lap msch-staged -- vp exec msch --staged",
            ],
            "pre-push": ["vp exec msch --pre-push", "vp run ci"],
          },
        }),
      ),
    ).toStrictEqual([]);
  });
});
