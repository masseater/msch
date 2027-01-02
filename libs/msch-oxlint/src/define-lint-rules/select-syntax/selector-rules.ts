import { Record as Rec, pipe } from "effect";
import type { Rule } from "vite-plus/lint/plugins";

import { MODEL_CALL_RULES } from "./model-call-rules.ts";
import { RESOURCE_RULES } from "./resource-rules.ts";
import { selectorRule } from "./selector-rule.ts";
import { SPAN_RULES } from "./span-rules.ts";
import { TEST_HONESTY_RULES } from "./test-honesty-rules.ts";

/** @hime5 msch.selector-rules.registry */
export const SELECTOR_RULES: Readonly<Record<string, Rule>> = pipe(
  { ...RESOURCE_RULES, ...MODEL_CALL_RULES, ...SPAN_RULES, ...TEST_HONESTY_RULES },
  Rec.map(selectorRule),
);
