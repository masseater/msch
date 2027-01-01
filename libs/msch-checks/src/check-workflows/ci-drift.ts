import { withDifferingLines } from "@r_masseater/msch-workspace/differing-lines";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Match, pipe } from "effect";

import type { CiDrift } from "./drift.ts";
import { findCiDrift } from "./sync-ci.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.ci-drift.setup-rule */
const SETUP_RULE: RuleName = "ci-setup";

/** @hime5 msch.ci-drift.ref-rule */
const REF_RULE: RuleName = "ci-template-ref";

/** @hime5 msch.ci-drift.workflow-rule */
const WORKFLOW_RULE: RuleName = "ci-template-workflow";

/** @hime5 msch.ci-drift.setup-message */
const SETUP_MESSAGE =
  "differs from what `msch ci` writes. Run `msch ci`: it puts the shared `setup` action where a job runs `vp`, removes the hand-written cache steps, keeps the cache workflow that cleans up old entries and removes its `verify` job, because the verify run of main already saves what that job saved, lets a job with the shared `verify` action read the runs before it, starts the release workflow after every verify run of main that passed, and keeps one job that calls the shared finished workflow after every other job, which records the run.";

/** @hime5 msch.ci-drift.ref-message */
const REF_MESSAGE =
  "pins a different commit of the template than the other workflows. Run `msch ci` to pin them all to one.";

/** @hime5 msch.ci-drift.workflow-message */
const WORKFLOW_MESSAGE =
  "differs from the template's workflow, which Renovate does not update because it only moves the pinned commits. Run `msch ci`: it writes the template's triggers and jobs, which call the shared workflows, and keeps the inputs the repository gives them.";

const setupProblem = problemInFile(SETUP_RULE);

const refProblem = problemInFile(REF_RULE);

const workflowProblem = problemInFile(WORKFLOW_RULE);

const problemOf = ({ file, reason, actual, expected }: CiDrift): Problem =>
  Match.value(reason).pipe(
    Match.when("setup", () =>
      setupProblem(file, withDifferingLines(SETUP_MESSAGE, actual, expected)),
    ),
    Match.when("ref", () => refProblem(file, REF_MESSAGE)),
    Match.when("workflow", () =>
      workflowProblem(file, withDifferingLines(WORKFLOW_MESSAGE, actual, expected)),
    ),
    Match.exhaustive,
  );

/** @internal */
export const checkCiDrift = Effect.fn(function* checkCiDrift(root: string) {
  const drifts = yield* findCiDrift(root);
  return pipe(drifts, Arr.map(problemOf));
});
