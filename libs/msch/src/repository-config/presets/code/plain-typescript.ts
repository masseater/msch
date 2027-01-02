import { definePreset } from "@r_masseater/vpa-presets";

import { jsPlugin } from "#/repository-config/presets/lint-plugins.ts";
import { TESTS, VITE_CONFIGS } from "#/repository-config/presets/source-files.ts";

/** @hime5 msch.presets.plain-typescript */
export const plainTypescript = definePreset({
  reason: "TypeScript は型を消さず、新しい標準の書き方だけで書く",
  parts: {
    lint: () => ({
      jsPlugins: [jsPlugin("msch-lint")],
      rules: {
        "msch-lint/array-from-async": "error",
        "msch-lint/declared-arguments": "error",
        "msch-lint/explicit-import-path": "error",
        "msch-lint/get-or-insert": "error",
        "msch-lint/inline-exports": "error",
        "msch-lint/namespace-as-value": "error",
        "msch-lint/no-boilerplate-regex": "error",
        "msch-lint/no-type-erasure": "error",
        "msch-lint/readonly-parameters": "error",
        "msch-lint/separate-min-max": "error",
        "msch-lint/typed-calls-not-reflect": "error",
      },
      overrides: [
        {
          files: [...TESTS, ...VITE_CONFIGS],
          rules: { "msch-lint/declared-arguments": "off" },
        },
        { files: TESTS, rules: { "msch-lint/no-type-erasure": "off" } },
      ],
    }),
  },
});
