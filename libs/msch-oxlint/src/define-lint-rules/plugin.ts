import { Record as Rec, pipe } from "effect";
import type { Plugin } from "vite-plus/lint/plugins";

import { CODED_RULES } from "./coded-rules.ts";
import { ruleOf } from "./intent-rule.ts";
import { INTENTS } from "./intents.ts";
import { reExportOnlyEntries } from "./re-export-only-entries.ts";
import { SELECTOR_RULES } from "./selector-rules.ts";
import { wiringOnlyCommands } from "./wiring-only-commands.ts";

/** @hime5 msch.lint-rules.plugin */
export const mschLintPlugin: Plugin & { readonly meta: { readonly name: string } } = {
  meta: { name: "msch-lint" },
  rules: {
    ...CODED_RULES,
    "re-export-only-entries": reExportOnlyEntries,
    "wiring-only-commands": wiringOnlyCommands,
    ...pipe(INTENTS, Rec.map(ruleOf)),
    ...SELECTOR_RULES,
  },
};
