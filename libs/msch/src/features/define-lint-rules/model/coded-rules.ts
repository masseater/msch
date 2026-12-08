import type { Rule } from "vite-plus/lint/plugins";

import { arrayFromAsync } from "./array-from-async.ts";
import { ecosystemReaders } from "./ecosystem-readers.ts";
import { getOrInsert } from "./get-or-insert.ts";
import { IMPORT_RULES } from "./import-rules.ts";
import { inlineExports } from "./inline-exports.ts";
import { mcpToolLayer } from "./mcp-tool-layer.ts";
import { readonlyParameters } from "./readonly-parameters.ts";
import { separateMinMax } from "./separate-min-max.ts";
import { VIDEO_RULES } from "./video-rules.ts";

/**
 * Lint rules written in code that the msch plugin registers, keyed by the name they are configured
 * under.
 * @hime5 msch.coded-rules.registry
 */
export const CODED_RULES: Readonly<Record<string, Rule>> = {
  "array-from-async": arrayFromAsync,
  "ecosystem-readers": ecosystemReaders,
  "get-or-insert": getOrInsert,
  "inline-exports": inlineExports,
  "mcp-tool-layer": mcpToolLayer,
  "readonly-parameters": readonlyParameters,
  "separate-min-max": separateMinMax,
  ...IMPORT_RULES,
  ...VIDEO_RULES,
};
