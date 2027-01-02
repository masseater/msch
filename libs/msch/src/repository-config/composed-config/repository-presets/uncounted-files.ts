import { exclusionsIn } from "@r_masseater/msch-oxlint/dead-code";
import { definePreset } from "@r_masseater/vpa-presets";

import type { WorkspaceSettings } from "./repository-facts.ts";

export const uncountedFiles = ({ files }: WorkspaceSettings): ReturnType<typeof definePreset> => {
  const { ignoreDependencies, overrides, ...exclusions } = exclusionsIn(files);
  return definePreset({
    reason: "生成した物、外から写した物、検査の入力は、使われ方を数えない",
    parts: { fallow: { ignoreDependencies } },
    except: { "*": { fallow: exclusions }, "nothing-unused": { fallow: { overrides } } },
  });
};
