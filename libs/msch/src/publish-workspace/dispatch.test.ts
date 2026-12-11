import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Record as Rec, pipe } from "effect";
import { array, boolean, constantFrom, record } from "fast-check";

import { onlyUnacquired, stepsOf } from "./dispatch.ts";

/** @hime5 msch.test.dispatch.runs */
const RUNS = 100;

/** @hime5 msch.test.dispatch.zero */
const ZERO = 0;

/** @hime5 msch.test.dispatch.one */
const ONE = 1;

/** @hime5 msch.test.dispatch.runner-id */
const RUNNER = 7;

/** @hime5 msch.test.dispatch.max-jobs */
const MAX_JOBS = 6;

/** @hime5 msch.test.dispatch.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 msch.test.dispatch.authority */
const AUTHORITY = "libs/msch/AGENTS.md";

/** @hime5 msch.test.dispatch.conclusion */
type Conclusion = "success" | "failure" | "cancelled" | "skipped";

/** @hime5 msch.test.dispatch.job-plan */
interface JobPlan {
  readonly conclusion: Conclusion;
  readonly runner_id: number;
}

/** @hime5 msch.test.dispatch.steps-plan */
interface StepsPlan {
  readonly mschNeedsFu4: boolean;
  readonly mschNeedsWism: boolean;
  readonly fu4NeedsWism: boolean;
  readonly mschNpm: boolean;
  readonly fu4Npm: boolean;
  readonly wismNpm: boolean;
}

/** @hime5 msch.test.dispatch.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const checkField = ({ observations, checkpoint, law, expected }: FieldCheck): Verdict =>
  differs(checkpoint, law, observedAt(observations, checkpoint), expected) ?? pass;

/** @hime5 msch.test.dispatch.steps-plan-arb */
const stepsPlanArb = record({
  mschNeedsFu4: boolean(),
  mschNeedsWism: boolean(),
  fu4NeedsWism: boolean(),
  mschNpm: boolean(),
  fu4Npm: boolean(),
  wismNpm: boolean(),
});

/** @hime5 msch.test.dispatch.job-arb */
const jobArb = record({
  conclusion: constantFrom<Conclusion>("success", "failure", "cancelled", "skipped"),
  runner_id: constantFrom(ZERO, RUNNER),
});

/** @hime5 msch.test.dispatch.run-plan-arb */
const runPlanArb = record({
  conclusion: constantFrom<Conclusion>("failure", "cancelled", "success"),
  jobs: array(jobArb, { minLength: ZERO, maxLength: MAX_JOBS }),
});

const isUnacquiredJob = (job: JobPlan): boolean =>
  job.conclusion === "cancelled" && job.runner_id === ZERO;

const depsForMsch = (plan: StepsPlan): Readonly<Record<string, string>> => {
  const entries: (readonly [string, string])[] = [["effect", "4.2.0"]];
  if (plan.mschNeedsFu4) {
    entries.push(["@r_masseater/fu4", "workspace:*"]);
  }
  if (plan.mschNeedsWism) {
    entries.push(["@r_masseater/wism", "workspace:*"]);
  }
  return Rec.fromEntries(entries);
};

const depsForFu4 = (plan: StepsPlan): Readonly<Record<string, string>> => {
  if (plan.fu4NeedsWism) {
    return { "@r_masseater/wism": "workspace:*" };
  }
  return {};
};

oracleProperty({
  id: "msch.publish-workspace.steps-of",
  owns: ["src/publish-workspace/dispatch.ts#stepsOf"],
  law: {
    statement:
      "stepsOf maps each due workspace to a step whose needs contain only due workspace:* dependencies that publish to npm, ignoring non-npm and external dependencies.",
    authority: AUTHORITY,
    limits:
      "Evaluated on a 3-workspace set with random npm flags and workspace:* dependency edges.",
  },
  histories: {
    arbitrary: stepsPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    const mschNeeds: string[] = [];
    if (plan.mschNeedsFu4 && plan.fu4Npm) {
      mschNeeds.push("libs/fu4");
    }
    if (plan.mschNeedsWism && plan.wismNpm) {
      mschNeeds.push("libs/wism");
    }
    const fu4Needs: string[] = [];
    if (plan.fu4NeedsWism && plan.wismNpm) {
      fu4Needs.push("libs/wism");
    }
    return {
      steps: [
        { directory: "libs/msch", needs: mschNeeds },
        { directory: "libs/fu4", needs: fu4Needs },
        { directory: "libs/wism", needs: [] },
      ],
    };
  },
  driver: (plan, observe) => {
    const steps = stepsOf([
      {
        directory: "libs/msch",
        manifest: { name: "@r_masseater/msch", version: "1.0.0", dependencies: depsForMsch(plan) },
        npm: plan.mschNpm,
      },
      {
        directory: "libs/fu4",
        manifest: { name: "@r_masseater/fu4", version: "1.0.0", dependencies: depsForFu4(plan) },
        npm: plan.fu4Npm,
      },
      {
        directory: "libs/wism",
        manifest: { name: "@r_masseater/wism", version: "1.0.0", dependencies: {} },
        npm: plan.wismNpm,
      },
    ]);
    observe(
      "steps",
      pipe(
        steps,
        Arr.map((step) => ({ directory: step.directory, needs: [...step.needs] })),
      ),
    );
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "steps",
      law: "stepsOf npm dependency needs",
      expected: expected.steps,
    }),
});

oracleProperty({
  id: "msch.publish-workspace.only-unacquired",
  owns: ["src/publish-workspace/dispatch.ts#onlyUnacquired"],
  law: {
    statement:
      "onlyUnacquired returns true if and only if the run concluded with failure, at least one job was cancelled without a runner, and no job failed or was cancelled after acquiring a runner.",
    authority: AUTHORITY,
    limits: "Evaluated on finished runs with up to 6 jobs and runner IDs 0 or 7.",
  },
  histories: {
    arbitrary: runPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    eligible:
      plan.conclusion === "failure" &&
      pipe(plan.jobs, Arr.some(isUnacquiredJob)) &&
      !pipe(
        plan.jobs,
        Arr.some(
          (job) =>
            job.conclusion === "failure" ||
            (job.conclusion === "cancelled" && !isUnacquiredJob(job)),
        ),
      ),
  }),
  driver: (plan, observe) => {
    observe("eligible", onlyUnacquired(plan));
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "eligible",
      law: "onlyUnacquired predicate",
      expected: expected.eligible,
    }),
});
