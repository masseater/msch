import type { Fu4Config } from "@r_masseater/fu4";
import { recommended } from "@r_masseater/fu4-rules";

import { checkerInputs } from "#/config/index.ts";

import { workflowPolicy } from "./policy.ts";

/** @internal */
export const fu4Of = (): Fu4Config => ({
  ignores: checkerInputs,
  extends: [recommended(), workflowPolicy()],
});
