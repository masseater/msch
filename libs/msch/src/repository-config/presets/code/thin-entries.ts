import { definePreset } from "@r_masseater/vpa-presets";

import { jsPlugin } from "#/repository-config/presets/lint-plugins.ts";

/** @hime5 msch.presets.thin-entries */
export const thinEntries = definePreset({
  reason: "入口のファイルには中身を置かず、中のモジュールをつなぐだけにする",
  parts: {
    lint: () => ({
      jsPlugins: [jsPlugin("msch-lint")],
      overrides: [
        { files: ["**/bin/**"], rules: { "msch-lint/wiring-only-commands": "error" } },
        {
          files: ["**/index.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"],
          rules: { "msch-lint/re-export-only-entries": "error" },
        },
      ],
    }),
  },
});
