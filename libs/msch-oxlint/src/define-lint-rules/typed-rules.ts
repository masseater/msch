import type { Rule } from "vite-plus/lint/plugins";

import { noTypeErasure } from "./no-type-erasure.ts";
import { plainFunctionIsPure } from "./plain-function-is-pure.ts";
import { readonlyParameters } from "./readonly-parameters.ts";
import { selectiveErrorRecovery } from "./selective-error-recovery.ts";

/** @hime5 msch.typed-rules.registry */
export const TYPED_RULES: Readonly<Record<string, Rule>> = {
  "no-type-erasure": noTypeErasure,
  "plain-function-is-pure": plainFunctionIsPure,
  "readonly-parameters": readonlyParameters,
  "selective-error-recovery": selectiveErrorRecovery,
};
