import { Array as Arr, Option, Record as Rec, Struct, pipe } from "effect";
import { describe, expect, it } from "vite-plus/test";

import type { WorkspaceSettings } from "#/features/build-workspace-settings/index.ts";
import { MARKDOWN_IGNORES, MARKDOWN_RULES } from "#/features/define-lint-preset/index.ts";
import { fu4Of } from "#/features/guard-workflows/index.ts";

import type { Expectations, FinalConfig } from "./config-sections.ts";
import { weakeningsOf } from "./config-weakenings.ts";
import { COMMIT_LINT, FORMAT, STAGED, repositoryConfig } from "./repository-config.ts";
import {
  CI_TASKS,
  GIT_HOOKS,
  MSCH_TASK_COMMANDS,
  MSCH_VERIFY_COMMANDS,
} from "./repository-tasks.ts";
import { TEXT_IGNORES, builtTextRuleNames, secretsOf } from "./repository-text.ts";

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
  ignoredDirectories: [],
  testProjects: ["apps/web"],
  tasks: { verify: [], test: [], native: [] },
  devDependencies: {},
  dependencies: {},
  indexSkill: Option.none(),
  articles: [],
};

const EXPECTED: Expectations = {
  enabledRules: new Set(["eslint/no-console", "baseline-js/use-baseline"]),
  text: { ignores: TEXT_IGNORES, builtRuleNames: builtTextRuleNames },
  markdown: { ignores: MARKDOWN_IGNORES, rules: MARKDOWN_RULES },
  tasks: MSCH_TASK_COMMANDS,
  verifyTasks: Rec.keys(MSCH_VERIFY_COMMANDS),
  ciTasks: CI_TASKS,
  secrets: secretsOf(),
  fixed: { commitlint: COMMIT_LINT, fu4: fu4Of(), staged: STAGED, fmt: FORMAT },
  gitHooks: GIT_HOOKS,
};

const built = repositoryConfig({
  workspace: WORKSPACE,
  overrides: [{ files: ["apps/**"], rules: { "msch-lint/db-writes-in-writers": "error" } }],
  textlint: { properNouns: ["超かぐや姫!"], rules: { prh: { rulePaths: ["./prh.yml"] } } },
  run: { tasks: { "db-check-all": "vp run -r db:check" } },
});

const anchorsOf = (config: FinalConfig): readonly string[] =>
  pipe(
    weakeningsOf(EXPECTED)(config),
    Arr.map(({ anchor }) => anchor),
  );

const present = <Value>(value: Value | undefined): Value =>
  Option.getOrThrowWith(
    Option.fromUndefinedOr(value),
    () => new Error("repositoryConfig left out a section"),
  );

const lint = present(built.lint);
const textlint = present(built.textlint);
const y8 = present(built.y8);
const run = present(built.run);

const withLint = (changed: object): FinalConfig => ({ ...built, lint: { ...lint, ...changed } });

const withOverride = (override: object): FinalConfig =>
  withLint({ overrides: [...present(lint.overrides), override] });

const withText = (changed: object): FinalConfig => ({
  ...built,
  textlint: { ...textlint, ...changed },
});

describe("weakeningsOf on the built config", () => {
  it("finds nothing in the config repositoryConfig builds", () => {
    expect(anchorsOf(built)).toStrictEqual([]);
  });

  it("accepts a later override that only adds a rule the preset does not enable", () => {
    expect(
      anchorsOf(
        withOverride({
          files: ["apps/**"],
          rules: { "msch-lint/db-writes-in-writers": ["error", { writers: ["x"] }] },
        }),
      ),
    ).toStrictEqual([]);
  });

  it("finds a repository without the lint preset", () => {
    expect(anchorsOf(Struct.omit(built, ["lint"]))).toStrictEqual(["defineConfig"]);
  });
});

describe("weakeningsOf on lint overrides", () => {
  it("finds an override that turns a rule off", () => {
    expect(
      anchorsOf(withOverride({ files: ["**/*.ts"], rules: { "eslint/no-console": "off" } })),
    ).toStrictEqual(["eslint/no-console"]);
  });

  it("finds an override that lowers a rule to a warning", () => {
    expect(
      anchorsOf(withOverride({ files: ["**/*.ts"], rules: { "eslint/no-console": "warn" } })),
    ).toStrictEqual(["eslint/no-console"]);
  });

  it("finds an override that changes the options of a preset rule", () => {
    expect(
      anchorsOf(
        withOverride({
          files: ["src/gpu.ts"],
          rules: { "baseline-js/use-baseline": ["error", { ignoreFeatures: ["webgpu"] }] },
        }),
      ),
    ).toStrictEqual(["baseline-js/use-baseline"]);
  });
});

describe("weakeningsOf on the lint section", () => {
  it("finds a rule turned off in the top-level rules", () => {
    expect(
      anchorsOf(withLint({ rules: { ...lint.rules, "eslint/no-console": "off" } })),
    ).toStrictEqual(["lint"]);
  });

  it("finds files taken out of lint", () => {
    const ignorePatterns = [...present(lint.ignorePatterns), "apps/old/**"];

    expect(anchorsOf(withLint({ ignorePatterns }))).toStrictEqual(["ignorePatterns"]);
  });

  it("finds a lowered category", () => {
    expect(
      anchorsOf(withLint({ categories: { ...lint.categories, pedantic: "off" } })),
    ).toStrictEqual(["lint"]);
  });
});

describe("weakeningsOf on text checks", () => {
  it("finds a textlint rule turned off after repositoryConfig", () => {
    expect(
      anchorsOf(
        withText({
          rules: { ...textlint.rules, "@r_masseater/preset-ja": { "no-taigendome": false } },
        }),
      ),
    ).toStrictEqual(["@r_masseater/preset-ja"]);
  });

  it("finds a textlint source that leaves out msch's rules", () => {
    expect(
      anchorsOf(withText({ sources: [{ files: ["**/*.ts"], rules: { prh: {} } }] })),
    ).toStrictEqual(["textlint", "textlint", "textlint"]);
  });

  it("finds files taken out of the text checks", () => {
    expect(anchorsOf(withText({ ignores: [...TEXT_IGNORES, "docs/**"] }))).toStrictEqual([
      "ignores",
    ]);
  });

  it("accepts files taken out of the Markdown pass that an article store checks with msch's rules", () => {
    const stores = repositoryConfig({
      workspace: { ...WORKSPACE, articles: ["apps/zenn/articles/**/*.md"] },
    });

    expect(anchorsOf({ ...built, textlint: stores.textlint })).toStrictEqual([]);
  });

  it("finds Markdown rules changed or files taken out after markdownOf", () => {
    expect(
      anchorsOf({
        ...built,
        y8: { ...y8, ignores: [...MARKDOWN_IGNORES, "docs/**"], rules: { MD013: "off" } },
      }),
    ).toStrictEqual(["ignores", "y8"]);
  });
});

describe("weakeningsOf on tasks and secrets", () => {
  it("finds a verify task replaced or left out", () => {
    expect(
      anchorsOf({
        ...built,
        run: {
          ...run,
          tasks: {
            ...run.tasks,
            check: { command: "true" },
            verify: { command: [], dependsOn: ["test", "msch"] },
          },
        },
      }),
    ).toStrictEqual(["run", "verify", "verify", "verify", "verify", "verify", "verify", "verify"]);
  });

  it("finds a ci task that leaves out verify or the tests", () => {
    expect(
      anchorsOf({
        ...built,
        run: { ...run, tasks: { ...run.tasks, ci: { command: [], dependsOn: ["verify"] } } },
      }),
    ).toStrictEqual(["ci"]);
  });

  it("accepts the tasks repositoryConfig builds", () => {
    expect(anchorsOf(built)).toStrictEqual([]);
  });

  it("accepts the metered check tasks that usage in vite.config.ts builds", () => {
    expect(
      anchorsOf(
        repositoryConfig({
          workspace: WORKSPACE,
          usage: { endpoint: "https://usage.example", apiKeyEnv: "USAGE_KEY" },
        }),
      ),
    ).toStrictEqual([]);
  });

  it("finds findings or files taken out of the secret scan", () => {
    expect(
      anchorsOf({ ...built, h56m: { ...built.h56m, filter: "matchesAny(finding.line, [`x`])" } }),
    ).toStrictEqual(["h56m"]);
  });
});

describe("weakeningsOf on the other sections repositoryConfig builds", () => {
  it("finds the commit, workflow and format settings replaced", () => {
    expect(
      anchorsOf({
        ...built,
        commitlint: { extends: [] },
        fu4: { extends: [] },
        staged: { "*": "true" },
        fmt: { ...FORMAT, ignorePatterns: [] },
      }),
    ).toStrictEqual(["commitlint", "fu4", "staged", "fmt"]);
  });

  it("finds the structure, dependency and test sections left out", () => {
    expect(anchorsOf(Struct.omit(built, ["wism", "dependencyRules", "test"]))).toStrictEqual([
      "defineConfig",
      "defineConfig",
      "defineConfig",
    ]);
  });

  it("finds a hook that drops a command msch puts there", () => {
    expect(
      anchorsOf(
        repositoryConfig({
          workspace: WORKSPACE,
          gitHooks: { "pre-push": ["vp exec msch --pre-push"], "commit-msg": [] },
        }),
      ),
    ).toStrictEqual(["gitHooks", "gitHooks"]);
  });

  it("accepts hooks that wrap msch's commands or run a task that runs verify", () => {
    expect(
      anchorsOf(
        repositoryConfig({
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

describe("weakeningsOf on the commit option", () => {
  it("accepts the commit subject scripts the option adds", () => {
    const scripted = repositoryConfig({
      workspace: WORKSPACE,
      commit: { subjectScripts: ["Han"] },
    });

    expect(anchorsOf(scripted)).toStrictEqual([]);
  });
});
