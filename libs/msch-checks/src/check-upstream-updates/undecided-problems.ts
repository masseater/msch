import { problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";

import { undecidedUpdates } from "./undecided-updates.ts";
import type { UndecidedUpdate } from "./undecided-updates.ts";

/** @hime5 msch.undecided-problems.rule */
const RULE: Parameters<typeof problemAtPosition>[0] = "undecided-upstream";

/** @hime5 msch.undecided-problems.first-column */
const FIRST_COLUMN = 1;

/** @hime5 msch.undecided-problems.verdicts */
const VERDICTS: Readonly<Record<UndecidedUpdate["outcome"], string>> = {
  undecided:
    "Nobody decided on these changes. Read them, then set reviewed, verdict and reason of the record.",
  unchecked: "It could not be checked. Check it by hand or rerun where the lookup is reachable.",
};

/** @internal */
export const checkUndecidedUpstreams = Effect.fn(function* checkUndecidedUpstreams(root: string) {
  const files = yield* RepositoryFiles;
  const found = yield* undecidedUpdates(root);
  return pipe(
    found,
    Arr.map(({ file, line, upstream, reviewed, detail, outcome }) =>
      problemAtPosition(RULE)(
        files.join(root, file),
        { line, column: FIRST_COLUMN },
        `${upstream} after ${reviewed}: ${detail}. ${VERDICTS[outcome]}`,
      ),
    ),
  );
});
