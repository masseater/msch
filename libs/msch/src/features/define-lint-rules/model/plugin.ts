import { Record as Rec, pipe } from "effect";
import type { Plugin } from "vite-plus/lint/plugins";

import { CODED_RULES } from "./coded-rules.ts";
import { ruleOf } from "./intent-rule.ts";
import { INTENTS } from "./intents.ts";
import { MODEL_CALL_RULES } from "./model-call-rules.ts";
import { RESOURCE_RULES } from "./resource-rules.ts";
import { selectorRule } from "./selector-rule.ts";
import { TEST_HONESTY_RULES } from "./test-honesty-rules.ts";
import { wiringOnlyCommands } from "./wiring-only-commands.ts";

/**
 * Lint plugin that bundles every msch rule, coded or declared by intent, resource, model call or
 * test honesty, so the lint preset can load them under one name.
 * @hime5 msch.define-lint-rules.plugin
 */
export const mschLintPlugin: Plugin & { readonly meta: { readonly name: string } } = {
  meta: { name: "msch-lint" },
  rules: {
    ...CODED_RULES,
    "wiring-only-commands": wiringOnlyCommands,
    ...pipe(INTENTS, Rec.map(ruleOf)),
    ...pipe(
      { ...RESOURCE_RULES, ...MODEL_CALL_RULES, ...TEST_HONESTY_RULES },
      Rec.map(selectorRule),
    ),
  },
};
