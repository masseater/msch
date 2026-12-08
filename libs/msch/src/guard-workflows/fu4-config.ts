import type { Fu4Config } from "@r_masseater/fu4";
import { recommended } from "@r_masseater/fu4/presets";

import { workflowPolicy } from "./policy.ts";

/** @internal */
export const fu4Of = (): Fu4Config => ({ extends: [recommended(), workflowPolicy()] });
