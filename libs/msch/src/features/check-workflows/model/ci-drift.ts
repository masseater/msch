import { findCiDrift } from "@r_masseater/vite-plus-adopt";
import { Array as Arr, Effect, pipe } from "effect";

import { problemInFile } from "#/shared/lib/problem.ts";
import type { Problem, RuleName } from "#/shared/lib/problem.ts";

const SETUP_RULE: RuleName = "ci-setup";
const REF_RULE: RuleName = "ci-template-ref";
const SETUP_MESSAGE =
  "differs from what `vpa ci` writes. Run `vpa ci`: it puts the shared `setup` action where a job runs `vp`, removes the hand-written cache steps and keeps the cache workflow that cleans up old entries.";
const REF_MESSAGE =
  "pins a different commit of the template than the other workflows. Run `vpa ci` to pin them all to one.";

const setupProblem = problemInFile(SETUP_RULE);
const refProblem = problemInFile(REF_RULE);

/** @internal */
export const checkCiDrift = Effect.fn("checkCiDrift")(function* checkCiDrift(root: string) {
  const drifts = yield* findCiDrift(root);
  return pipe(
    drifts,
    Arr.map(({ file, reason }): Problem => {
      if (reason === "setup") {
        return setupProblem(file, SETUP_MESSAGE);
      }
      return refProblem(file, REF_MESSAGE);
    }),
  );
});
