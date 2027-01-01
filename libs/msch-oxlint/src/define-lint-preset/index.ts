import decisionPlugin from "./decision-rules.ts";
import { alchemyRuntimeClassRules as alchemyRules } from "./lint-overrides.config.ts";
import { TESTS, lint as preset } from "./preset.ts";
import { textlintFilters as filters } from "./textlint-filters.config.ts";
import { textlintPresets as presets } from "./textlint-presets.config.ts";
import { tracedRules as traced } from "./traced-rules.config.ts";

export const lint = (): typeof preset => preset;
export const alchemyRuntimeClassRules = (): typeof alchemyRules => alchemyRules;
export const tracedRules = (): typeof traced => traced;
export const textlintPresets = (): typeof presets => presets;
export const textlintFilters = (): typeof filters => filters;
export const lintedAsTests = (): typeof TESTS => TESTS;
export const decisionRulesPlugin = (): typeof decisionPlugin => decisionPlugin;

export { structureOf } from "./structure.config.ts";
export { markdownOf } from "./markdown.config.ts";
export { boundariesOf, fallowOf, repeatsOf } from "./fallow.config.ts";
