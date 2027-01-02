import { definePreset } from "@r_masseater/vpa-presets";

/** @hime5 msch.presets.verify-before-push */
export const verifyBeforePush = definePreset({
  reason: "main に入れる前に、手元で全部の検査を通す",
  parts: {
    gitHooks: { "pre-push": ["vp exec msch --pre-push", "vp exec msch verify verify"] },
  },
});
