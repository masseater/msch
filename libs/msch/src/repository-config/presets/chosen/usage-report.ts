import { definePreset } from "@r_masseater/vpa-presets";

import { UsageOptions } from "./usage-options.ts";

/** @hime5 msch.presets.usage-report */
export const usageReport = definePreset({
  reason: "使われない規則と export を見つけるため、実行ごとの使用回数を送る",
  parameters: UsageOptions,
  parts: () => ({}),
});
