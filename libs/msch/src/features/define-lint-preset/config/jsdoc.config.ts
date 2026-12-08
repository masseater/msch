import { CONCEPT_TAG } from "@r_masseater/hime5";
import type { UserConfig } from "vite-plus";

type LintRules = NonNullable<NonNullable<UserConfig["lint"]>["rules"]>;

/** @hime5 msch.jsdoc-config.jsdoc-rules Lint rules of the preset that limit JSDoc tags to the concept tag and limit the size of files and functions. */
export const jsdocRules = {
  "jsdoc/check-tag-names": ["error", { definedTags: [CONCEPT_TAG, "stability"] }],
  "eslint/max-lines": ["error", { max: 300, skipComments: true, skipBlankLines: true }],
  "eslint/max-lines-per-function": ["error", { max: 50, skipComments: true }],
  "jsdoc/require-param": "off",
  "jsdoc/require-returns": "off",
} satisfies LintRules;
