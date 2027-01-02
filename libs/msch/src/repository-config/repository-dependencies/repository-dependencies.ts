import type { collectWorkspaceSettings } from "@r_masseater/msch-checks/build-workspace-settings";
import { requiredStack, stackReplacements } from "@r_masseater/msch-vocabulary";
import { Array as Arr, Option, Record as Rec, pipe } from "effect";
import type { Effect } from "effect";
import type { UserConfig } from "vite-plus";

type WorkspaceSettings = Effect.Success<ReturnType<typeof collectWorkspaceSettings>>;

export type DependencyRules = NonNullable<UserConfig["dependencyRules"]>;

/** @hime5 msch.repository-dependencies.replacements */
type Replacements = Readonly<Record<string, string>>;

type Banned = NonNullable<DependencyRules["banned"]>;

const reasonFor =
  (reason: string, replacements: Replacements) =>
  (name: string): string =>
    pipe(
      Rec.get(replacements, name),
      Option.match({
        onNone: () => reason,
        onSome: (replacement) => `${reason}。${name} の代わりに ${replacement} を使う`,
      }),
    );

/** @internal */
export const bannedWith =
  (replacements: Replacements) =>
  (stack: Banned): Banned =>
    pipe(
      Rec.toEntries(stack),
      Arr.flatMap(([reason, names]) =>
        pipe(Arr.groupBy(names, reasonFor(reason, replacements)), Rec.toEntries),
      ),
      Rec.fromEntries,
    );

/** @hime5 msch.repository-dependencies.plugin-dependencies */
export const PLUGIN_DEPENDENCIES =
  "Claude Code installs a plugin's dependencies from its own package.json and lockfile, where only exact registry versions install";

export const dependencyRulesOf = (workspace: WorkspaceSettings): DependencyRules => ({
  banned: bannedWith(stackReplacements)(requiredStack),
  exactDependencies: { [PLUGIN_DEPENDENCIES]: workspace.plugins },
});
