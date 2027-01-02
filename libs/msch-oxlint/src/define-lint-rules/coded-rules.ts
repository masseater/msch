import type { Rule } from "vite-plus/lint/plugins";

import { ecosystemReaders } from "./ecosystem-readers.ts";
import { inlineExports } from "./export-inline/index.ts";
import { IMPORT_RULES } from "./import-modules/index.ts";
import { arrayFromAsync, getOrInsert } from "./modernize-collections/index.ts";
import { TYPED_RULES } from "./read-types/index.ts";
import { effectGenInFn } from "./repair-gen/index.ts";
import { separateMinMax } from "./separate-min-max.ts";
import { noBoilerplateRegex } from "./simplify-regex/index.ts";

/** @hime5 msch.coded-rules.registry */
export const CODED_RULES: Readonly<Record<string, Rule>> = {
  "array-from-async": arrayFromAsync,
  "ecosystem-readers": ecosystemReaders,
  "effect-gen-in-fn": effectGenInFn,
  "get-or-insert": getOrInsert,
  "inline-exports": inlineExports,
  "no-boilerplate-regex": noBoilerplateRegex,
  "separate-min-max": separateMinMax,
  ...IMPORT_RULES,
  ...TYPED_RULES,
};
