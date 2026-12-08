import type { Rule } from "vite-plus/lint/plugins";

import { explicitImportPath } from "./explicit-import-path.ts";
import { namespaceAsValue } from "./namespace-as-value.ts";

/** @hime5 msch.import-rules.import-rules Lint rules about how modules are imported, keyed by the rule id the msch plugin registers them under. */
export const IMPORT_RULES: Readonly<Record<string, Rule>> = {
  "explicit-import-path": explicitImportPath,
  "namespace-as-value": namespaceAsValue,
};
