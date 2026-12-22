import type { fu4 } from "@r_masseater/fu4";
import { recommended } from "@r_masseater/fu4-rules";

import { checkerInputs } from "#/config/index.ts";

import { workflowPolicy } from "./policy.ts";

type Fu4Config = ReturnType<typeof fu4>["settings"]["Type"];

/**
 * @hime5 msch.guard-workflows.zizmor-online-variable
 * @internal
 */
export const ZIZMOR_ONLINE = "MSCH_ZIZMOR_ONLINE";

/** @internal */
export const fu4Of = (online: boolean): Fu4Config => ({
  ignores: checkerInputs,
  extends: [recommended({ zizmor: { online } }), workflowPolicy()],
});
