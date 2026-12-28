import { withGroups, withStableShards } from "@r_masseater/msch-checks/test-projects";
import { boundariesOf, fallowOf, repeatsOf } from "@r_masseater/msch-oxlint/define-lint-preset";
import { Array as Arr, Option } from "effect";
import type { UserConfig } from "vite-plus";

import { gitHooksOf, recordBuilt } from "#/config-weakenings/index.ts";
import { textlintGiven } from "#/repository-text/index.ts";

import { distributedConfig } from "./distributed-config.ts";
import { mergeConfig } from "./given-config.ts";
import { runOf, runTasksOf } from "./repository-run.ts";
import type { DerivedOptions } from "./repository-run.ts";

type Tasks = ReturnType<typeof runTasksOf>;

const preparedText = (given: UserConfig): UserConfig =>
  Option.match(Option.fromUndefinedOr(given.textlint), {
    onNone: () => given,
    onSome: (textlint) => ({ ...given, textlint: textlintGiven(textlint) }),
  });

const withBuiltTasks = (config: UserConfig, tasks: Tasks): UserConfig => ({
  ...config,
  run: { ...config.run, tasks: { ...runTasksOf(config), ...tasks } },
});

const lintOverridesOf = (
  base: UserConfig,
  { lint }: DerivedOptions["workspace"],
): readonly unknown[] => {
  const { overrides = [] } = base.lint ?? {};
  return Arr.difference(overrides, lint.overrides);
};

/** @internal */
export const configOf = (options: DerivedOptions): UserConfig => {
  const { given, workspace, zizmorOnline = false } = options;
  const derivedFallow = [
    boundariesOf([...workspace.members, ...workspace.plugins]),
    { entry: [...workspace.lint.deployEntries, ...workspace.lint.launchedEntries] },
  ];
  const run = runOf(options);
  const base = withStableShards({
    ...distributedConfig(workspace, options.cargo, zizmorOnline),
    fallow: fallowOf([...derivedFallow, ...workspace.fallow]),
    run,
  });
  const { gitHooks, ...rest } = preparedText(given);
  const merged = withGroups(mergeConfig(base, rest));
  const config = {
    ...merged,
    gitHooks: gitHooksOf(runTasksOf(merged), gitHooks),
  };
  const givenFallow = Option.toArray(Option.fromUndefinedOr(given.fallow));
  recordBuilt(withStableShards(withBuiltTasks(config, { ...run.tasks })), {
    fallowRepeats: repeatsOf(derivedFallow, [...workspace.fallow, ...givenFallow]),
    lintOverrides: lintOverridesOf(base, workspace),
  });
  return config;
};
