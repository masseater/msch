import { stackBans } from "@r_masseater/msch-checks/check-dependencies";
import { dependencies } from "@r_masseater/vpa-lintframe/data-files";
import { definePreset } from "@r_masseater/vpa-presets";
import type { Option } from "effect";

import type { RepositoryFacts, WorkspaceSettings } from "./repository-facts.ts";

/** @hime5 msch.repository-presets.plugin-dependencies */
const PLUGIN_DEPENDENCIES =
  "Claude Code installs a plugin's dependencies from its own package.json and lockfile, where only exact registry versions install";

/** @hime5 msch.repository-presets.manifests */
const MANIFESTS = ["**/package.json"];

export const declaredDependencies = (
  { plugins }: WorkspaceSettings,
  peers: Option.Option.Value<RepositoryFacts["peers"]>,
): ReturnType<typeof definePreset> =>
  definePreset({
    reason: "依存は用途ごとに決めたものだけを使い、ワークスペースの間で版をそろえる",
    parts: {
      treelint: {
        plugins: { dependencies: dependencies() },
        overrides: [
          {
            files: MANIFESTS,
            rules: {
              "dependencies/banned": ["error", { bans: stackBans(peers) }],
              "dependencies/versions": ["error", { exact: { [PLUGIN_DEPENDENCIES]: plugins } }],
              "dependencies/peer-ranges": "error",
            },
          },
        ],
      },
    },
  });
