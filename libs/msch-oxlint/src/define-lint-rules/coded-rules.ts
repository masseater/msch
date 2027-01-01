import type { Rule } from "vite-plus/lint/plugins";

import { arrayFromAsync } from "./array-from-async.ts";
import { ecosystemReaders } from "./ecosystem-readers.ts";
import { effectGenInFn } from "./effect-gen-in-fn.ts";
import { getOrInsert } from "./get-or-insert.ts";
import { IMPORT_RULES } from "./import-rules.ts";
import { inlineExports } from "./inline-exports.ts";
import { noBoilerplateRegex } from "./no-boilerplate-regex.ts";
import { separateMinMax } from "./separate-min-max.ts";
import { TYPED_RULES } from "./typed-rules.ts";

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
