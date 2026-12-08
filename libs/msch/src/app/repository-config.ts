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
  ToolsSection,
  UsageOptions,
} from "./repository-tasks.ts";
import { secretsOf, textlintOf } from "./repository-text.ts";
import type { TextOptions } from "./repository-text.ts";

/** Extra lint rules a repository applies to a set of files, optionally leaving some of them out. */
export interface AddedOverride {
  readonly files: readonly string[];
  readonly excludeFiles?: readonly string[];
  readonly rules: AddedRulesValue;
}

/**
 * Settings a repository passes to repositoryConfig to adjust commits, lint, text, Markdown, tasks,
 * hooks and fallow.
 */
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
}

/** One entry of the oxlint overrides list in the Vite+ config. */
type OxlintOverride = NonNullable<NonNullable<UserConfig["lint"]>["overrides"]>[number];

/** Task cache settings that also keep script and task results in a remote cache. */
interface SharedCache {
  readonly scripts: true;
  readonly tasks: true;
  readonly remote: { readonly url: string };
}

/** Chooses the run cache: local only, or shared through the remote cache URL when one is given. */
const cacheOf = (remoteCache: string | undefined): SharedCache | true =>
  pipe(
    Option.fromNullishOr(remoteCache),
    Option.match({
      onNone: (): SharedCache | true => true,
      onSome: (url) => ({ scripts: true, tasks: true, remote: { url } }),
    }),
  );

/**
 * Formats every staged file before a commit, ignoring files the formatter does not handle.
 * @hime5 msch.repository-config.staged
 */
const STAGED = { "*": "vp fmt --no-error-on-unmatched-pattern" };

/**
 * Formatter settings every repository shares: exempt paths skipped and imports, Tailwind classes
 * and package.json keys sorted.
 * @hime5 msch.repository-config.format
 */
const FORMAT = {
  ignorePatterns: exempt,
  sortImports: true,
  sortTailwindcss: true,
  sortPackageJson: true,
};

/** Turns an extra override from the repository options into an oxlint override entry. */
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

/**
 * Builds the lint section from the preset, the per-workspace overrides and the repository's own
 * additions.
 */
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

/**
 * Repository options after the workspace settings and Cargo inputs have been read from disk.
 * @internal
 */
export interface DerivedOptions extends Omit<RepositoryOptions, "root"> {
  readonly workspace: WorkspaceSettings;
  readonly cargo: Option.Option<CargoInputs>;
}

/**
 * Assembles the whole Vite+ config of a repository from its options and records it for later
 * checks.
 * @internal
 */
export const configOf = (options: DerivedOptions): UserConfig => {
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
    run: {
      cache: cacheOf(run.remoteCache),
      tasks: tasksOf({
        workspace,
        commands: run.tasks ?? {},
        usage: Option.fromUndefinedOr(usage),
        cargo,
      }),
    },
  });
};
