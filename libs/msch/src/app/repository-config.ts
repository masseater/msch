import { Array as Arr, Option, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import type {
  AddedRulesValue,
  WorkspaceSettings,
} from "#/features/build-workspace-settings/index.ts";
import type { MarkdownOptions, FallowConfig } from "#/features/define-lint-preset/index.ts";
import {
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
import { gitHooksOf, tasksOf } from "./repository-tasks.ts";
import type { CargoInputs, GitHooksSection, UsageOptions } from "./repository-tasks.ts";
import { secretsOf, textlintOf } from "./repository-text.ts";
import type { TextOptions } from "./repository-text.ts";

export { COMMIT_LINT } from "./repository-commit.ts";
export { PLUGIN_DEPENDENCIES } from "./repository-dependencies.ts";
export { secretsOf } from "./repository-text.ts";
export { GIT_HOOKS } from "./repository-tasks.ts";

export interface AddedOverride {
  readonly files: readonly string[];
  readonly excludeFiles?: readonly string[];
  readonly rules: AddedRulesValue;
}

export interface RepositoryOptions {
  readonly workspace: WorkspaceSettings;
  readonly commit?: CommitOptions;
  readonly overrides?: readonly AddedOverride[];
  readonly textlint?: TextOptions;
  readonly markdown?: Omit<MarkdownOptions, "indexSkill">;
  readonly run?: {
    readonly tasks?: Readonly<Record<string, string>>;
    readonly remoteCache?: string;
  };
  readonly usage?: UsageOptions;
  readonly cargo?: { readonly inputs: CargoInputs };
  readonly gitHooks?: GitHooksSection;
  readonly fallow?: FallowConfig;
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

export const STAGED = { "*": "vp fmt --no-error-on-unmatched-pattern" };

export const FORMAT = {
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
}: RepositoryOptions): NonNullable<UserConfig["lint"]> => ({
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

export const repositoryConfig = (options: RepositoryOptions): UserConfig => {
  const {
    workspace,
    commit,
    textlint = {},
    markdown = {},
    run = {},
    usage,
    cargo,
    gitHooks,
    fallow,
  } = options;
  const ownFallow = Option.toArray(Option.fromUndefinedOr(fallow));
  const cargoInputs = Option.map(Option.fromUndefinedOr(cargo), ({ inputs }) => inputs);
  return recordBuilt({
    commitlint: commitlintOf(commit),
    dependencyRules: dependencyRulesOf(workspace),
    h56m: secretsOf(),
    wism: structureOf({
      members: workspace.members,
      ignorePatterns: exempt,
    }),
    textlint: textlintOf({ ...textlint, articles: workspace.articles }),
    y8: markdownOf({ ...markdown, indexSkill: workspace.indexSkill }),
    fu4: fu4Of(),
    fallow: fallowOf([...workspace.fallow, ...ownFallow]),
    test: { projects: [...workspace.testProjects], passWithNoTests: true },
    staged: STAGED,
    gitHooks: gitHooksOf(gitHooks),
    fmt: FORMAT,
    lint: lintOf(options),
    run: {
      cache: cacheOf(run.remoteCache),
      tasks: tasksOf({
        workspace,
        commands: run.tasks ?? {},
        usage: Option.fromUndefinedOr(usage),
        cargo: cargoInputs,
      }),
    },
  });
};
