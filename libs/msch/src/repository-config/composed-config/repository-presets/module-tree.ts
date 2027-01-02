import { boundariesOf } from "@r_masseater/msch-oxlint/dead-code";
import { structureOf } from "@r_masseater/msch-oxlint/module-tree";
import { exempt } from "@r_masseater/msch-vocabulary";
import { definePreset } from "@r_masseater/vpa-presets";

import type { WorkspaceSettings } from "./repository-facts.ts";

export const moduleTree = ({
  members,
  plugins,
  packagedPlugins,
  crates,
}: WorkspaceSettings): ReturnType<typeof definePreset> =>
  definePreset({
    reason: "ファイルは使う側の近くに置き、ワークスペースどうしは決めた向きだけで読む",
    parts: {
      wism: () =>
        structureOf({ members, plugins, packagedPlugins, crates, ignorePatterns: exempt }),
      fallow: () => ({
        ...boundariesOf([...members, ...plugins]),
        rules: { "boundary-violation": "error" },
      }),
    },
  });
