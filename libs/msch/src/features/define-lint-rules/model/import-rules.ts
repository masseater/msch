import type { Rule } from "vite-plus/lint/plugins";

import { explicitImportPath } from "./explicit-import-path.ts";
import { namespaceAsValue } from "./namespace-as-value.ts";

export const IMPORT_RULES: Readonly<Record<string, Rule>> = {
  "explicit-import-path": explicitImportPath,
  "namespace-as-value": namespaceAsValue,
};
