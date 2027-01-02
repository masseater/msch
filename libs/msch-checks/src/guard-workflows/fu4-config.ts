import type { fu4 } from "@r_masseater/fu4";
import { recommended, zizmor } from "@r_masseater/fu4-rules";
import { checkerInputs } from "@r_masseater/msch-vocabulary";

import { workflowPolicy } from "./policy.ts";

type Fu4Config = ReturnType<typeof fu4>["settings"]["Type"];

/** @hime5 msch.fu4-config.online-audits */
const ONLINE_AUDITS = {
  "zizmor/impostor-commit": "error",
  "zizmor/known-vulnerable-actions": "error",
  "zizmor/ref-confusion": "error",
} as const;

/** @internal */
export const fu4Of = (): Fu4Config => ({
  ignores: checkerInputs,
  extends: [recommended(), workflowPolicy()],
});

/** @internal */
export const onlineAuditsOf = (): Fu4Config => ({
  extends: [{ ...zizmor({ online: true }), ignores: checkerInputs, rules: ONLINE_AUDITS }],
});
