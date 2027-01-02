import { definePreset } from "@r_masseater/vpa-presets";

/** @hime5 msch.presets.client-server-split */
export const clientServerSplit = definePreset({
  reason: "ブラウザーで動くコードとサーバーで動くコードを混ぜない",
  parts: {
    fallow: {
      rules: {
        "invalid-client-export": "error",
        "mixed-client-server-barrel": "error",
        "misplaced-directive": "error",
        "route-collision": "error",
        "dynamic-segment-name-conflict": "error",
      },
    },
  },
});
