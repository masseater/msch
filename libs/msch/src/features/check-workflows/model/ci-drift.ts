import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Match, pipe } from "effect";

import type { CiDrift } from "./drift.ts";
import { findCiDrift } from "./sync-ci.ts";

/**
 * Rule reported when a workflow's setup and cache steps differ from what the CI generator writes.
 * @hime5 msch.ci-drift.setup-rule
 */
const SETUP_RULE: RuleName = "ci-setup";

/**
 * Rule reported when a workflow pins a template commit different from the other workflows.
 * @hime5 msch.ci-drift.ref-rule
 */
const REF_RULE: RuleName = "ci-template-ref";

/**
 * Rule reported when a workflow copied from the template has diverged from it.
 * @hime5 msch.ci-drift.workflow-rule
 */
const WORKFLOW_RULE: RuleName = "ci-template-workflow";

/**
 * Explains that the job setup drifted and what running the CI generator will change.
 * @hime5 msch.ci-drift.setup-message
 */
const SETUP_MESSAGE =
  "differs from what `msch ci` writes. Run `msch ci`: it puts the shared `setup` action where a job runs `vp`, removes the hand-written cache steps, keeps the cache workflow that cleans up old entries, and replaces the ci-telemetry and wake jobs of a workflow with one job that calls the shared finished workflow after every other job, which records the run.";

/**
 * Explains that the pinned template commit is inconsistent and how to align every workflow.
 * @hime5 msch.ci-drift.ref-message
 */
const REF_MESSAGE =
  "pins a different commit of the template than the other workflows. Run `msch ci` to pin them all to one.";

/**
 * Explains why Renovate cannot repair a diverged template workflow and that the CI generator
 * rewrites it.
 * @hime5 msch.ci-drift.workflow-message
 */
const WORKFLOW_MESSAGE =
  "differs from the template's workflow, which Renovate does not update because it only moves the pinned commits. Run `msch ci`: it writes the template's triggers and jobs, which call the shared queue workflows, and keeps the inputs the repository gives them.";

/** Reports a file whose job setup drifted from the generated form. */
const setupProblem = problemInFile(SETUP_RULE);

/** Reports a file pinning a different template commit. */
const refProblem = problemInFile(REF_RULE);

/** Reports a file whose triggers and jobs diverged from the template. */
const workflowProblem = problemInFile(WORKFLOW_RULE);

/** Turns one detected drift into the finding for its reason. */
const problemOf = ({ file, reason }: CiDrift): Problem =>
  Match.value(reason).pipe(
    Match.when("setup", () => setupProblem(file, SETUP_MESSAGE)),
    Match.when("ref", () => refProblem(file, REF_MESSAGE)),
    Match.when("workflow", () => workflowProblem(file, WORKFLOW_MESSAGE)),
    Match.exhaustive,
  );

/**
 * Finds every workflow that differs from what the CI generator would write and reports each as a
 * finding.
 * @internal
 */
export const checkCiDrift = Effect.fn("checkCiDrift")(function* checkCiDrift(root: string) {
  const drifts = yield* findCiDrift(root);
  return pipe(drifts, Arr.map(problemOf));
});
