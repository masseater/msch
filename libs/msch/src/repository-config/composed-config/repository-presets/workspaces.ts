import { mergeValue } from "@r_masseater/msch-workspace/merge-value";
import type { sectionOf } from "@r_masseater/msch-workspace/merge-value";
import { definePreset } from "@r_masseater/vpa-presets";
import { Array as Arr, Record as Rec, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import type { WorkspaceSettings } from "./repository-facts.ts";

type FallowSection = ReturnType<typeof sectionOf>;

type Lint = NonNullable<UserConfig["lint"]>;

type Override = NonNullable<Lint["overrides"]>[number];

/** @hime5 msch.repository-presets.plugin-dependencies */
export const PLUGIN_DEPENDENCIES =
  "Claude Code installs a plugin's dependencies from its own package.json and lockfile, where only exact registry versions install";

const overriding = (
  files: readonly string[],
  rules: NonNullable<Override["rules"]>,
): readonly Override[] =>
  pipe(
    [files],
    Arr.filter(Arr.isReadonlyArrayNonEmpty),
    Arr.map((named) => ({ files: [...named], rules })),
  );

const lintFor = (
  files: readonly string[],
  rules: NonNullable<Override["rules"]>,
): { readonly lint: Lint } => ({ lint: { overrides: [...overriding(files, rules)] } });

export const workspaces = ({
  lint: { publicEntries, deployEntries, siteEntries, launchedEntries, alchemyRuntimeClasses, mods },
  plugins,
  testProjects,
  fallow,
}: WorkspaceSettings): ReturnType<typeof definePreset> =>
  definePreset({
    reason: "ワークスペースの入口、テスト、依存は、package.json と設定から見つける",
    parts: {
      ...lintFor([...deployEntries, ...siteEntries], { "msch-lint/traced-effect-run": "error" }),
      test: { projects: [...testProjects] },
      fallow: Arr.reduce<FallowSection, FallowSection>(
        fallow,
        { entry: [...deployEntries, ...launchedEntries] },
        (merged, own) => Rec.union(merged, own, mergeValue),
      ),
      dependencyRules: { exactDependencies: { [PLUGIN_DEPENDENCIES]: plugins } },
    },
    except: {
      "named-exports": lintFor(
        [...publicEntries, ...deployEntries, ...siteEntries, ...alchemyRuntimeClasses],
        { "import/no-default-export": "off" },
      ),
      effect: lintFor(alchemyRuntimeClasses, {
        "effecttsgo/api-stability-leak": "off",
        "effecttsgo/strict-effect-provide": "off",
      }),
      "plain-typescript": lintFor(mods, { "msch-lint/get-or-insert": "off" }),
    },
  });
