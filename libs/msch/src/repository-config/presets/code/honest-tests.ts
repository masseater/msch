import { definePreset } from "@r_masseater/vpa-presets";

import { jsPlugin } from "#/repository-config/presets/lint-plugins.ts";
import { TESTS, VITE_CONFIGS } from "#/repository-config/presets/source-files.ts";

/** @hime5 msch.presets.honest-tests */
export const honestTests = definePreset({
  reason: "テストは本物を動かし、身代わりと不安定さの隠しを使わない",
  parts: {
    lint: () => ({
      jsPlugins: [jsPlugin("msch-lint"), jsPlugin("msch-oracle")],
      overrides: [
        {
          files: [...TESTS, ...VITE_CONFIGS],
          rules: {
            "msch-lint/no-test-doubles": "error",
            "msch-lint/no-flake-masking": "error",
          },
        },
      ],
    }),
  },
});
