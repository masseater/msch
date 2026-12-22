import { listConfigFiles } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";

import { recordScriptFrom } from "#/concept-facts.ts";

/** @internal */
export const conceptUnitsOf = Effect.fn(function* conceptUnitsOf(root: string) {
  const files = yield* RepositoryFiles;
  const configs = yield* listConfigFiles(root);
  return {
    script: recordScriptFrom(root),
    configs: pipe(
      configs,
      Arr.map((config) => files.relative(root, config)),
    ),
  };
});
