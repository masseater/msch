import { definePreset } from "@r_masseater/vpa-presets";

import { jsPlugin } from "#/repository-config/presets/lint-plugins.ts";

/** @hime5 msch.presets.vite-plus */
export const vitePlus = definePreset({
  reason: "ビルド、テスト、検査は Vite+ を通して使う",
  parts: {
    lint: () => ({
      jsPlugins: [jsPlugin("vite-plus")],
      rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    }),
  },
});
