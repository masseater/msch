import type { createDecisionPlugin } from "@r_masseater/oxlint-plugin-decision";

import { decisionRulesPlugin } from "#/define-lint-preset/index.ts";

/** @hime5 msch-oxlint.decision-rules.default */
const plugin: ReturnType<typeof createDecisionPlugin> = decisionRulesPlugin();

export default plugin;
