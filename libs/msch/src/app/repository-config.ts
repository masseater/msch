import { fileURLToPath } from "node:url";

import { Array as Arr, Option, Record as Rec, pipe } from "effect";
import type { UserConfig } from "vite-plus";
import type { OxlintOverride } from "vite-plus/lint";

import type { WorkspaceSettings } from "#/features/build-workspace-settings/index.ts";
import type { MarkdownOptions } from "#/features/define-lint-preset/index.ts";
import {
  decisionTestRules,
  exempt,
  lint as preset,
  markdownOf,
  requiredStack,
  structureOf,
} from "#/features/define-lint-preset/index.ts";
import { fu4Of } from "#/features/guard-workflows/index.ts";
import type { AddedRulesValue } from "#/shared/lib/added-rules.ts";

import { tasksOf } from "./repository-tasks.ts";
import type { CargoInputs, UsageOptions } from "./repository-tasks.ts";
import { secretsOf, textlintOf } from "./repository-text.ts";
import type { TextOptions } from "./repository-text.ts";

export { secretsOf } from "./repository-text.ts";

export interface AddedOverride {
  readonly files: readonly string[];
  readonly excludeFiles?: readonly string[];
  readonly rules: AddedRulesValue;
}

export interface RepositoryOptions {
  readonly workspace: WorkspaceSettings;
  readonly overrides?: readonly AddedOverride[];
  readonly textlint?: TextOptions;
  readonly markdown?: Omit<MarkdownOptions, "indexSkill">;
  readonly run?: {
    readonly tasks?: Readonly<Record<string, string>>;
    readonly remoteCache?: string;
  };
  readonly usage?: UsageOptions;
  readonly cargo?: { readonly inputs: CargoInputs };
}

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

type Allowed = NonNullable<NonNullable<UserConfig["dependencyRules"]>["allowed"]>;

const allowedIn = (
  allowances: WorkspaceSettings["devDependencies"],
  field: "dependencies" | "devDependencies",
): Allowed =>
  pipe(
    allowances,
    Rec.map(({ workspaces, dependencies }) => ({ workspaces, dependencies, fields: [field] })),
  );

const COMMIT_CONVENTION = fileURLToPath(import.meta.resolve("@commitlint/config-conventional"));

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
    ...pipe(overrides, Arr.map(added)),
    ...workspace.lint.overrides,
    { files: ["**/*.test.ts"], rules: decisionTestRules },
  ],
});

export const repositoryConfig = (options: RepositoryOptions): UserConfig => {
  const { workspace, textlint = {}, markdown = {}, run = {}, usage, cargo } = options;
  return {
    commitlint: { extends: [COMMIT_CONVENTION] },
    dependencyRules: {
      allowed: {
        ...allowedIn(workspace.devDependencies, "devDependencies"),
        ...allowedIn(workspace.dependencies, "dependencies"),
      },
      banned: requiredStack,
      peerRanges: "intersect",
    },
    h56m: secretsOf(),
    wism: structureOf({
      members: workspace.members,
      ignorePatterns: exempt,
    }),
    textlint: textlintOf({ ...textlint, articles: workspace.articles }),
    y8: markdownOf({ ...markdown, indexSkill: workspace.indexSkill }),
    fu4: fu4Of(),
    test: { projects: [...workspace.testProjects], passWithNoTests: true },
    staged: { "*": "vp fmt --no-error-on-unmatched-pattern" },
    fmt: {
      ignorePatterns: exempt,
      sortImports: true,
      sortTailwindcss: true,
      sortPackageJson: true,
    },
    lint: lintOf(options),
    run: {
      cache: cacheOf(run.remoteCache),
      tasks: tasksOf({
        workspace,
        commands: run.tasks ?? {},
        usage: Option.fromUndefinedOr(usage),
        cargo: Option.map(Option.fromUndefinedOr(cargo), ({ inputs }) => inputs),
      }),
    },
  };
};
