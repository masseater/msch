import { configExportProblems } from "./config-export.ts";
import type { ConfigFile } from "./config-file.ts";
import { emptySettingProblems } from "./empty-settings.ts";
import { inlinePluginProblems } from "./inline-plugins.ts";
import { misplacedSettingProblems } from "./misplaced-settings.ts";
import { removedSettingProblems } from "./removed-settings.ts";
import { unmatchedFilesProblems } from "./unmatched-files.ts";

type Problem = ReturnType<typeof configExportProblems>[number];

/** @internal */
export const configProblems =
  (listed: readonly string[]) =>
  (config: ConfigFile): readonly Problem[] => [
    ...configExportProblems(config),
    ...emptySettingProblems(config),
    ...misplacedSettingProblems(config),
    ...removedSettingProblems(config),
    ...inlinePluginProblems(config),
    ...unmatchedFilesProblems(listed)(config),
  ];
