import { CONCEPT_TAG } from "@r_masseater/hime5";
import type { UserConfig } from "vite-plus";

/** Shape of the rule table a Vite+ lint configuration accepts. */
type LintRules = NonNullable<NonNullable<UserConfig["lint"]>["rules"]>;

/**
 * AST selectors for the module-level definitions that must carry a JSDoc comment with a
 * description.
 * @hime5 msch.jsdoc-config.documented-definitions
 */
const DOCUMENTED_DEFINITIONS = [
  "Program > VariableDeclaration",
  "Program > ExportNamedDeclaration > VariableDeclaration",
  "TSInterfaceDeclaration",
  "TSTypeAliasDeclaration",
  "TSEnumDeclaration",
];

/**
 * Lint rules of the preset that require described JSDoc on module-level definitions and limit the
 * size of files and functions.
 * @hime5 msch.jsdoc-config.jsdoc-rules
 */
export const jsdocRules = {
  "jsdoc-js/require-jsdoc": ["error", { publicOnly: false, contexts: DOCUMENTED_DEFINITIONS }],
  "jsdoc-js/require-description": [
    "error",
    { contexts: [...DOCUMENTED_DEFINITIONS, "FunctionDeclaration"] },
  ],
  "jsdoc-js/informative-docs": "error",
  "jsdoc/check-tag-names": ["error", { definedTags: [CONCEPT_TAG, "stability"] }],
  "eslint/max-lines": ["error", { max: 300, skipComments: true, skipBlankLines: true }],
  "eslint/max-lines-per-function": ["error", { max: 50, skipComments: true }],
  "jsdoc/require-param": "off",
  "jsdoc/require-returns": "off",
} satisfies LintRules;
