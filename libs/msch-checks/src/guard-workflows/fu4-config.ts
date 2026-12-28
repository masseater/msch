import type { fu4 } from "@r_masseater/fu4";
import { recommended } from "@r_masseater/fu4-rules";
import { checkerInputs } from "@r_masseater/msch-vocabulary";

import { workflowPolicy } from "./policy.ts";

type Fu4Config = ReturnType<typeof fu4>["settings"]["Type"];

/** @internal */
export const fu4Of = (online: boolean): Fu4Config => ({
  ignores: checkerInputs,
  extends: [recommended({ zizmor: { online } }), workflowPolicy()],
});
