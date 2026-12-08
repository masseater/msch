import { Array as Arr, Option, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import type {
  AddedRulesValue,
  WorkspaceSettings,
} from "#/features/build-workspace-settings/index.ts";
import type { MarkdownOptions, FallowConfig } from "#/features/define-lint-preset/index.ts";
import {
  boundariesOf,
  decisionTestRules,
  exempt,
  fallowOf,
  lint as preset,
  markdownOf,
  structureOf,
  tracedRules,
} from "#/features/define-lint-preset/index.ts";
import { fu4Of } from "#/features/guard-workflows/index.ts";

import { recordBuilt } from "./built-config.ts";
import { commitlintOf } from "./repository-commit.ts";
import type { CommitOptions } from "./repository-commit.ts";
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

export interface AddedOverride {
  readonly files: readonly string[];
  readonly excludeFiles?: readonly string[];
  readonly rules: AddedRulesValue;
}

export interface RepositoryOptions {
  readonly root: string;
  readonly commit?: CommitOptions;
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
}

type OxlintOverride = NonNullable<NonNullable<UserConfig["lint"]>["overrides"]>[number];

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

/** @hime5 msch.repository-config.staged Formats every staged file before a commit, ignoring files the formatter does not handle. */
const STAGED = { "*": "vp fmt --no-error-on-unmatched-pattern" };

/** @hime5 msch.repository-config.format Formatter settings every repository shares: exempt paths skipped and imports, Tailwind classes and package.json keys sorted. */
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
    ...pipe(overrides, Arr.map(added)),
    ...workspace.lint.overrides,
    { files: ["**/*.test.ts"], rules: decisionTestRules },
  ],
});

/** @internal */
export interface DerivedOptions extends Omit<RepositoryOptions, "root"> {
  readonly workspace: WorkspaceSettings;
  readonly cargo: Option.Option<CargoInputs>;
  readonly units: TaskOptions["units"];
  readonly compat: TaskOptions["compat"];
}

const runOf = ({
  workspace,
  run = {},
  usage,
  cargo,
  units,
  compat,
}: DerivedOptions): NonNullable<UserConfig["run"]> => ({
  cache: cacheOf(run.remoteCache),
  tasks: tasksOf({
    workspace,
    commands: run.tasks ?? {},
    usage: Option.fromUndefinedOr(usage),
    cargo,
    units,
    compat,
  }),
});

/** @internal */
export const configOf = (options: DerivedOptions): UserConfig => {
  const { workspace, commit, textlint = {}, markdown = {}, gitHooks, fallow } = options;
  const ownFallow = Option.toArray(Option.fromUndefinedOr(fallow));
  return recordBuilt({
    commitlint: commitlintOf(commit),
    dependencyRules: dependencyRulesOf(workspace),
    h56m: secretsOf(),
    wism: structureOf({
      members: workspace.members,
      plugins: workspace.plugins,
      kinds: workspace.kinds,
      ignorePatterns: exempt,
    }),
    textlint: textlintOf(textlint),
    comments: commentsOf(options.comments),
    y8: markdownOf({ ...markdown, indexSkill: workspace.indexSkill }),
    fu4: fu4Of(),
    fallow: fallowOf([
      boundariesOf([...workspace.members, ...workspace.plugins]),
      { entry: [...workspace.lint.deployEntries] },
      ...workspace.fallow,
      ...ownFallow,
    ]),
    tools: toolsOf(options.tools),
    test: { projects: [...workspace.testProjects], passWithNoTests: true },
    staged: STAGED,
    gitHooks: gitHooksOf(gitHooks),
    fmt: FORMAT,
    lint: lintOf(options),
    run: runOf(options),
  });
};
