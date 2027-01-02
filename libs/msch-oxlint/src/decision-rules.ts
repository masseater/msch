import type { createDecisionPlugin } from "@r_masseater/oxlint-plugin-decision";

import { decisionPlugin } from "./decision-questions/index.ts";

/** @hime5 msch.decision-rules.default */
const plugin: ReturnType<typeof createDecisionPlugin> = decisionPlugin;

export default plugin;
