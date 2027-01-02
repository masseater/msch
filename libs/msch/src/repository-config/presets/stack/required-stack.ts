import { definePreset } from "@r_masseater/vpa-presets";

/** @hime5 msch.presets.required-stack */
export const requiredStack = definePreset({
  reason: "用途ごとに決めたライブラリだけを使う",
  parts: {
    fallow: { rules: { "policy-violation": "error", "feature-flag": "error" } },
  },
});
