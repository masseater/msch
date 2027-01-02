import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";

import { configFiles } from "./config-file.ts";
import { configProblems } from "./config-problems.ts";
import { packagedSkillProblems } from "./packaged-skills.ts";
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
    ...pipe(configs, Arr.flatMap(configProblems(listed))),
    ...Arr.flatten(packaged),
    ...(yield* vitestConfigProblems(root)),
  ];
});
