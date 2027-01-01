import decisionPlugin from "./decision-rules.ts";
import { alchemyRuntimeClassRules } from "./lint-overrides.config.ts";
import { lint } from "./preset.ts";
import { textlintFilters } from "./textlint-filters.config.ts";
import { textlintPresets } from "./textlint-presets.config.ts";
import { tracedRules } from "./traced-rules.config.ts";

export const sharedLint = (): typeof lint => lint;
export const sharedAlchemyRuntimeClassRules = (): typeof alchemyRuntimeClassRules =>
  alchemyRuntimeClassRules;
export const sharedTracedRules = (): typeof tracedRules => tracedRules;
export const sharedTextlintPresets = (): typeof textlintPresets => textlintPresets;
export const sharedTextlintFilters = (): typeof textlintFilters => textlintFilters;
export const decisionRulesPlugin = (): typeof decisionPlugin => decisionPlugin;
