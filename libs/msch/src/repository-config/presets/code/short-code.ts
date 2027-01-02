import { definePreset } from "@r_masseater/vpa-presets";

import { TESTS, VITE_CONFIGS } from "#/repository-config/presets/source-files.ts";

/** @hime5 msch.presets.short-code.file-lines */
const FILE_LINES = 500;

/** @hime5 msch.presets.short-code.function-lines */
const FUNCTION_LINES = 50;

/** @hime5 msch.presets.short-code */
export const shortCode = definePreset({
  reason: "ファイルと関数を、一目で読める長さに保つ",
  parts: {
    lint: {
      plugins: ["eslint"],
      overrides: [
        {
          files: ["**"],
          excludeFiles: [...TESTS, ...VITE_CONFIGS],
          rules: {
            "eslint/max-lines": [
              "error",
              { max: FILE_LINES, skipComments: true, skipBlankLines: true },
            ],
          },
        },
        {
          files: ["**"],
          excludeFiles: VITE_CONFIGS,
          rules: {
            "eslint/max-lines-per-function": ["error", { max: FUNCTION_LINES, skipComments: true }],
          },
        },
      ],
    },
    fallow: { rules: { "long-file": "error" } },
  },
});
