import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";

import { configFiles } from "./config-file.ts";
import { emptySettingProblems } from "./empty-settings.ts";
import { inlinePluginProblems } from "./inline-plugins.ts";
import { misplacedSettingProblems } from "./misplaced-settings.ts";
import { packagedSkillProblems } from "./packaged-skills.ts";
import { removedSettingProblems } from "./removed-settings.ts";
import { unmatchedFilesProblems } from "./unmatched-files.ts";
import { vitestConfigProblems } from "./vitest-configs.ts";

/** @internal */
export const checkConfigSettings = Effect.fn(function* checkConfigSettings(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const configs = yield* configFiles(root);
  const packaged = yield* Effect.forEach(configs, (config) => packagedSkillProblems(root, config), {
    concurrency: "unbounded",
  });
  return [
    ...pipe(
      configs,
      Arr.flatMap((config) => [
        ...emptySettingProblems(config),
        ...misplacedSettingProblems(config),
        ...removedSettingProblems(config),
        ...inlinePluginProblems(config),
        ...unmatchedFilesProblems(listed)(config),
      ]),
    ),
    ...Arr.flatten(packaged),
    ...(yield* vitestConfigProblems(root)),
  ];
});
