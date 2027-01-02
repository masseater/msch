import { requiredStack as stack, stackReplacements } from "@r_masseater/msch-vocabulary";
import { definePreset } from "@r_masseater/vpa-presets";

import { bannedWith } from "./banned-packages.ts";

/** @hime5 msch.presets.required-stack */
export const requiredStack = definePreset({
  reason: "用途ごとに決めたライブラリだけを使う",
  parts: {
    dependencyRules: { banned: bannedWith(stackReplacements)(stack) },
    fallow: { rules: { "policy-violation": "error", "feature-flag": "error" } },
  },
});
