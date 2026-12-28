import { problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";

import { unresolvedReferences } from "./unresolved-references.ts";
import type { UnresolvedReference } from "./unresolved-references.ts";

/** @hime5 msch.reference-problems.rule */
const RULE: Parameters<typeof problemAtPosition>[0] = "stale-reference";

/** @hime5 msch.reference-problems.first-column */
const FIRST_COLUMN = 1;

/** @hime5 msch.reference-problems.verdicts */
const VERDICTS: Readonly<Record<UnresolvedReference["outcome"], string>> = {
  broken: "points to nothing:",
  unchecked: "could not be checked:",
};

/** @internal */
export const checkReferences = Effect.fn(function* checkReferences(root: string) {
  const files = yield* RepositoryFiles;
  const found = yield* unresolvedReferences(root);
  return pipe(
    found,
    Arr.map(({ file, line, reference, outcome, reason }) =>
      problemAtPosition(RULE)(
        files.join(root, file),
        { line, column: FIRST_COLUMN },
        `${reference} ${VERDICTS[outcome]} ${reason}`,
      ),
    ),
  );
});
