import { Array as Arr, Option, pipe } from "effect";
import type { TestProjectInlineConfiguration, UserConfig } from "vite-plus";

import type { AddedRulesValue, WorkspaceSettings } from "#/build-workspace-settings/index.ts";
import type { MarkdownOptions, FallowConfig } from "#/define-lint-preset/index.ts";
import {
  alchemyRuntimeClassRules,
  boundariesOf,
  decisionTestRules,
  exempt,
  fallowOf,
  lint as preset,
  markdownOf,
  repeatsOf,
  structureOf,
  tracedRules,
} from "#/define-lint-preset/index.ts";
import { fu4Of } from "#/guard-workflows/index.ts";

import { recordBuilt } from "./built-config.ts";
import { COMMIT_LINT } from "./repository-commit.ts";
import { dependencyRulesOf } from "./repository-dependencies.ts";
import { gitHooksOf, tasksOf, toolsOf } from "./repository-tasks.ts";
import type {
  CargoInputs,
  GitHooksSection,
  TaskOptions,
  ToolsSection,
  UsageOptions,
} from "./repository-tasks.ts";
import { commentsOf, secretsOf, textlintOf } from "./repository-text.ts";
import type { CommentOptions, TextOptions } from "./repository-text.ts";

/** @hime5 msch.repository-config.added-override */
export interface AddedOverride {
  readonly files: readonly string[];
  readonly excludeFiles?: readonly string[];
  readonly rules: AddedRulesValue;
}

/** @hime5 msch.repository-config.repository-options */
export interface RepositoryOptions {
  readonly root: string;
  readonly overrides?: readonly AddedOverride[];
  readonly textlint?: TextOptions;
  readonly markdown?: Omit<MarkdownOptions, "indexSkill">;
  readonly run?: {
    readonly tasks?: Readonly<Record<string, string>>;
    readonly remoteCache?: string;
  };
  readonly usage?: UsageOptions;
  readonly tools?: ToolsSection;
  readonly gitHooks?: GitHooksSection;
  readonly fallow?: FallowConfig;
  readonly comments?: CommentOptions;
  readonly testProjects?: readonly TestProjectInlineConfiguration[];
}

/** @hime5 msch.repository-config.built-config */
export type BuiltConfig = UserConfig & {
  readonly test: NonNullable<UserConfig["test"]> &
    Required<Pick<NonNullable<UserConfig["test"]>, "projects">>;
};

type OxlintOverride = NonNullable<NonNullable<UserConfig["lint"]>["overrides"]>[number];

/** @hime5 msch.repository-config.shared-cache */
interface SharedCache {
  readonly scripts: true;
  readonly tasks: true;
  readonly remote: { readonly url: string };
}

const cacheOf = (remoteCache: string | undefined): SharedCache | true =>
  pipe(
    Option.fromNullishOr(remoteCache),
    Option.match({
      onNone: (): SharedCache | true => true,
      onSome: (url) => ({ scripts: true, tasks: true, remote: { url } }),
    }),
  );

/** @hime5 msch.repository-config.staged */
const STAGED = { "*": "vp fmt --no-error-on-unmatched-pattern" };

/** @hime5 msch.repository-config.format */
const FORMAT = {
  ignorePatterns: exempt,
  sortImports: true,
  sortTailwindcss: true,
  sortPackageJson: true,
};

const added = ({ files, excludeFiles, rules }: AddedOverride): OxlintOverride =>
  pipe(
    Option.fromUndefinedOr(excludeFiles),
    Option.match({
      onNone: (): OxlintOverride => ({ files: [...files], rules: { ...rules } }),
      onSome: (excluded): OxlintOverride => ({
        files: [...files],
        excludeFiles: [...excluded],
        rules: { ...rules },
      }),
    }),
  );

const oracleOverridesOf = (dir: string): readonly OxlintOverride[] => [
  {
    files: [`${dir}/src/**/*.{ts,tsx}`],
    rules: {
      "msch-oracle/no-test-exports-or-imports": "error",
    },
  },
  {
    files: [`${dir}/src/**/*.{ts,tsx}`],
    excludeFiles: [
      `${dir}/src/**/*.test.{ts,tsx}`,
      `${dir}/src/**/*.boundary.test.{ts,tsx}`,
      `${dir}/src/**/*.test.fixture.ts`,
    ],
    rules: {
      "msch-oracle/probe-form": "error",
    },
  },
  {
    files: [`${dir}/src/**/*.test.{ts,tsx}`],
    excludeFiles: [`${dir}/src/**/*.boundary.test.{ts,tsx}`],
    rules: {
      "msch-oracle/oracle-file-only": "error",
      "msch-oracle/no-disabled-oracle": "error",
      "msch-oracle/pure-oracle-slots": "error",
      "msch-oracle/no-production-in-oracle-slots": "error",
      "msch-oracle/no-boundary-in-oracle-test": "error",
      "msch-oracle/no-tautological-check": "error",
      "msch-oracle/replayable-seed": "error",
    },
  },
  {
    files: [`${dir}/src/**/*.boundary.test.{ts,tsx}`],
    rules: {
      "msch-oracle/require-boundary-witness": "error",
      "msch-oracle/no-disabled-oracle": "error",
    },
  },
];

const lintOf = ({
  workspace,
  overrides = [],
}: DerivedOptions): NonNullable<UserConfig["lint"]> => ({
  ...preset,
  ignorePatterns: exempt,
  overrides: [
    ...preset.overrides,
    {
      files: [...workspace.lint.shadcnUi],
      rules: { "react/jsx-props-no-spreading": "off" },
    },
    {
      files: [
        ...workspace.lint.publicEntries,
        ...workspace.lint.deployEntries,
        ...workspace.lint.siteEntries,
      ],
      rules: { "import/no-default-export": "off" },
    },
    {
      files: [
        ...workspace.lint.deployEntries,
        ...workspace.lint.siteEntries,
        "**/*.server.ts",
        "**/*.server.tsx",
      ],
      excludeFiles: ["**/*.test.ts", "**/*.test.tsx"],
      rules: tracedRules,
    },
    {
      files: [...workspace.lint.alchemyRuntimeClasses],
      rules: alchemyRuntimeClassRules,
    },
    ...pipe(overrides, Arr.map(added)),
    ...workspace.lint.overrides,
    ...pipe(workspace.lint.oracles, Arr.flatMap(oracleOverridesOf)),
    { files: ["**/*.test.ts"], rules: decisionTestRules },
  ],
});

/**
 * @hime5 msch.repository-config.derived-options
 * @internal
 */
export interface DerivedOptions extends Omit<RepositoryOptions, "root"> {
  readonly workspace: WorkspaceSettings;
  readonly cargo: Option.Option<CargoInputs>;
  readonly units: TaskOptions["units"];
  readonly concepts: TaskOptions["concepts"];
  readonly compat: TaskOptions["compat"];
  readonly treeShaking: TaskOptions["treeShaking"];
  readonly workflows: TaskOptions["workflows"];
  readonly zizmorOnline?: boolean;
}

const runOf = ({
  workspace,
  run = {},
  usage,
  cargo,
  units,
  concepts,
  compat,
  treeShaking,
  workflows,
  testProjects = [],
}: DerivedOptions): NonNullable<UserConfig["run"]> => ({
  cache: cacheOf(run.remoteCache),
  tasks: tasksOf({
    workspace,
    commands: run.tasks ?? {},
    usage: Option.fromUndefinedOr(usage),
    cargo,
    units,
    concepts,
    compat,
    treeShaking,
    workflows,
    rootTests: Arr.isReadonlyArrayNonEmpty([...workspace.testProjects, ...testProjects]),
  }),
});

const inGroup = (
  { test = {}, ...project }: TestProjectInlineConfiguration,
  groupOrder: number,
): TestProjectInlineConfiguration => ({
  ...project,
  test: { ...test, sequence: { ...test.sequence, groupOrder } },
});

/** @internal */
export const configOf = (options: DerivedOptions): BuiltConfig => {
  const {
    workspace,
    textlint = {},
    markdown = {},
    gitHooks,
    fallow,
    testProjects = [],
    zizmorOnline = false,
  } = options;
  const derivedFallow = [
    boundariesOf([...workspace.members, ...workspace.plugins]),
    { entry: [...workspace.lint.deployEntries, ...workspace.lint.launchedEntries] },
  ];
  const ownFallows = [...workspace.fallow, ...Option.toArray(Option.fromUndefinedOr(fallow))];
  return recordBuilt(
    {
      commitlint: COMMIT_LINT,
      dependencyRules: dependencyRulesOf(workspace),
      h56m: secretsOf(),
      wism: structureOf({
        members: workspace.members,
        plugins: workspace.plugins,
        ignorePatterns: exempt,
      }),
      textlint: textlintOf(textlint),
      comments: commentsOf(options.comments),
      y8: markdownOf({ ...markdown, indexSkill: workspace.indexSkill }),
      fu4: fu4Of(zizmorOnline),
      fallow: fallowOf([...derivedFallow, ...ownFallows]),
      tools: toolsOf(options.tools),
      test: {
        projects: Arr.map([...workspace.testProjects, ...testProjects], inGroup),
        passWithNoTests: true,
      },
      staged: STAGED,
      gitHooks: gitHooksOf(gitHooks),
      fmt: FORMAT,
      lint: lintOf(options),
      run: runOf(options),
    },
    repeatsOf(derivedFallow, ownFallows),
  );
};
