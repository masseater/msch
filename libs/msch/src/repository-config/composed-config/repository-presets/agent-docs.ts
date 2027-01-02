import { markdownOf } from "@r_masseater/msch-oxlint/agent-docs";
import { definePreset } from "@r_masseater/vpa-presets";

import type { WorkspaceSettings } from "./repository-facts.ts";

export const agentDocs = ({ indexSkill }: WorkspaceSettings): ReturnType<typeof definePreset> =>
  definePreset({
    reason: "AGENTS.md とスキルは、エージェントが読む形を守って書く",
    parts: { y8: () => markdownOf(indexSkill) },
  });
