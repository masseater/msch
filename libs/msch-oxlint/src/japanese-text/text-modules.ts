import type { UserConfig } from "vite-plus";

import { textlintFilters } from "./textlint-filters.ts";
import { textlintPresets } from "./textlint-presets.ts";

type TextlintSection = NonNullable<UserConfig["textlint"]>;

export const textModules = (): Required<Pick<TextlintSection, "filterModules" | "presets">> => ({
  filterModules: textlintFilters,
  presets: textlintPresets,
});
