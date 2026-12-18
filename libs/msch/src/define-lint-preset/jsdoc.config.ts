import { CONCEPT_DISTINCT_TAG, CONCEPT_TAG } from "@r_masseater/hime5/tool-name";
import type { UserConfig } from "vite-plus";

type LintRules = NonNullable<NonNullable<UserConfig["lint"]>["rules"]>;

/** @hime5 msch.jsdoc-config.max-lines */
const MAX_LINES = 500;

/** @hime5 msch.jsdoc-config.jsdoc-rules */
export const jsdocRules = {
  "jsdoc/check-tag-names": [
    "error",
    { definedTags: [CONCEPT_TAG, CONCEPT_DISTINCT_TAG, "stability"] },
  ],
  "eslint/max-lines": ["error", { max: MAX_LINES, skipComments: true, skipBlankLines: true }],
  "eslint/max-lines-per-function": ["error", { max: 50, skipComments: true }],
  "jsdoc/require-param": "off",
  "jsdoc/require-returns": "off",
} satisfies LintRules;
