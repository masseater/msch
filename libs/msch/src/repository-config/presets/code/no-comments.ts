import { conceptTag } from "@r_masseater/hime5/tool-name";
import { definePreset } from "@r_masseater/vpa-presets";

/** @hime5 msch.presets.no-comments */
export const noComments = definePreset({
  reason: "説明はコードと名前に書き、コメントには道具が読む印だけを置く",
  parts: {
    lint: {
      plugins: ["jsdoc"],
      rules: {
        "jsdoc/check-tag-names": ["error", { definedTags: [conceptTag(), "stability"] }],
        "jsdoc/require-param": "off",
        "jsdoc/require-returns": "off",
      },
    },
    fallow: { rules: { "missing-suppression-reason": "error" } },
  },
});
