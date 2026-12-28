import { problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";

import { missingVersions } from "./published-dependencies.ts";
import type { Reach } from "./published-dependencies.ts";

/** @hime5 msch.unpublished-problems.rule */
const RULE: Parameters<typeof problemAtPosition>[0] = "unpublished-version";

/** @hime5 msch.unpublished-problems.first-column */
const FIRST_COLUMN = 1;

/** @internal */
export const checkUnpublished = Effect.fn(function* checkUnpublished(root: string, reach: Reach) {
  const files = yield* RepositoryFiles;
  const found = yield* missingVersions(root, reach);
  return pipe(
    found,
    Arr.map(({ file, line, dependency, reason }) =>
      problemAtPosition(RULE)(
        files.join(root, file),
        { line, column: FIRST_COLUMN },
        `${dependency} ${reason}`,
      ),
    ),
  );
});
