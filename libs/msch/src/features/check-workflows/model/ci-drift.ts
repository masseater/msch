import { Array as Arr, Effect, Match, pipe } from "effect";

import { problemInFile } from "#/shared/lib/problem.ts";
import type { Problem, RuleName } from "#/shared/lib/problem.ts";

import type { CiDrift } from "./drift.ts";
import { findCiDrift } from "./sync-ci.ts";

const SETUP_RULE: RuleName = "ci-setup";
const REF_RULE: RuleName = "ci-template-ref";
const WORKFLOW_RULE: RuleName = "ci-template-workflow";
const SETUP_MESSAGE =
  "differs from what `msch ci` writes. Run `msch ci`: it puts the shared `setup` action where a job runs `vp`, removes the hand-written cache steps, keeps the cache workflow that cleans up old entries, and replaces the ci-telemetry and wake jobs of a workflow with one job that calls the shared finished workflow after every other job, which records the run and reports a failure.";
const REF_MESSAGE =
  "pins a different commit of the template than the other workflows. Run `msch ci` to pin them all to one.";
const WORKFLOW_MESSAGE =
  "differs from the template's workflow, which Renovate does not update because it only moves the pinned commits. Run `msch ci`: it writes the template's triggers and jobs, which call the shared queue workflows, and keeps the inputs the repository gives them.";

const setupProblem = problemInFile(SETUP_RULE);
const refProblem = problemInFile(REF_RULE);
const workflowProblem = problemInFile(WORKFLOW_RULE);

const problemOf = ({ file, reason }: CiDrift): Problem =>
  Match.value(reason).pipe(
    Match.when("setup", () => setupProblem(file, SETUP_MESSAGE)),
    Match.when("ref", () => refProblem(file, REF_MESSAGE)),
    Match.when("workflow", () => workflowProblem(file, WORKFLOW_MESSAGE)),
    Match.exhaustive,
  );

/** @internal */
export const checkCiDrift = Effect.fn("checkCiDrift")(function* checkCiDrift(root: string) {
  const drifts = yield* findCiDrift(root);
  return pipe(drifts, Arr.map(problemOf));
});
