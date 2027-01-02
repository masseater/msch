import { mergeValue } from "@r_masseater/msch-workspace/merge-value";
import type { sectionOf } from "@r_masseater/msch-workspace/merge-value";
import { definePreset } from "@r_masseater/vpa-presets";
import { Array as Arr, Record as Rec, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import type { WorkspaceSettings } from "./repository-facts.ts";

type FallowSection = ReturnType<typeof sectionOf>;

type Lint = NonNullable<UserConfig["lint"]>;

type Override = NonNullable<Lint["overrides"]>[number];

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
  testProjects,
  fallow,
}: WorkspaceSettings): ReturnType<typeof definePreset> =>
  definePreset({
    reason: "ワークスペースの入口とテストは、package.json と設定から見つける",
    parts: {
      lint: {
        overrides: [
          ...overriding([...deployEntries, ...siteEntries], {
            "msch-lint/traced-effect-run": "error",
          }),
          ...overriding(mods, { "import/no-relative-parent-imports": "off" }),
        ],
      },
      test: { projects: [...testProjects] },
      fallow: Arr.reduce<FallowSection, FallowSection>(
        fallow,
        { entry: [...deployEntries, ...launchedEntries] },
        (merged, own) => Rec.union(merged, own, mergeValue),
      ),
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
