import { outputOf } from "@r_masseater/node-repo/github-workflow";
import type { VersionedPackageJson } from "@r_masseater/node-repo/kestrion";
import { Array as Arr, Config, Effect, Ref, Schedule, Schema, String as Str, pipe } from "effect";

import { workspaceDependencies } from "./dependencies.ts";
import type { Step } from "./order.ts";
import { inDependencyOrder } from "./order.ts";

/**
 * File name of the GitHub Actions workflow that publishes one workspace.
 * @hime5 msch.dispatch.workflow
 */
const WORKFLOW = "publish.yml";

/**
 * Pause between polls of a dispatched publish run's status.
 * @hime5 msch.dispatch.watch-interval
 */
const WATCH_INTERVAL = "30 seconds";

/**
 * How many times a failed status poll is retried before watching gives up.
 * @hime5 msch.dispatch.watch-retries
 */
const WATCH_RETRIES = 10;

/**
 * Run status GitHub reports once a workflow run has finished.
 * @hime5 msch.dispatch.completed-status
 */
const COMPLETED = "completed";

/**
 * Run conclusion GitHub reports when every job succeeded.
 * @hime5 msch.dispatch.success-conclusion
 */
const SUCCESS = "success";

/**
 * Run or job conclusion GitHub reports when something failed.
 * @hime5 msch.dispatch.failure-conclusion
 */
const FAILURE = "failure";

/**
 * Job conclusion GitHub reports when a job was cancelled, including when no runner ever picked it
 * up.
 * @hime5 msch.dispatch.cancelled-conclusion
 */
const CANCELLED = "cancelled";

/**
 * Runner id GitHub gives a job that no runner acquired.
 * @hime5 msch.dispatch.no-runner
 */
const NO_RUNNER = 0;

/**
 * Attempt number before the first run attempt, so the first completed attempt counts as new.
 * @hime5 msch.dispatch.no-attempt
 */
const NO_ATTEMPT = 0;

/** Decodes the run id and URL GitHub returns when a workflow dispatch asks for run details. */
const Dispatched = Schema.fromJsonString(
  Schema.Struct({ workflow_run_id: Schema.Finite, html_url: Schema.String }),
);

/** Decodes the status, conclusion and attempt number of a workflow run. */
const RunState = Schema.fromJsonString(
  Schema.Struct({
    status: Schema.String,
    conclusion: Schema.NullOr(Schema.String),
    run_attempt: Schema.Finite,
  }),
);

/** Conclusion of one job in a workflow run and the runner that took it, if any. */
const Job = Schema.Struct({
  conclusion: Schema.NullOr(Schema.String),
  runner_id: Schema.NullOr(Schema.Finite),
});

/** Decodes the job list GitHub returns for a workflow run. */
const Jobs = Schema.fromJsonString(Schema.Struct({ jobs: Schema.Array(Job) }));

/**
 * Overall conclusion of a completed run together with its jobs, used to decide whether it deserves
 * a rerun.
 * @internal
 */
export interface FinishedRun {
  readonly conclusion: string | null;
  readonly jobs: readonly (typeof Job.Type)[];
}

/** Tells whether a job was cancelled because no runner ever took it. */
const unacquired = ({ conclusion, runner_id: runner }: typeof Job.Type): boolean =>
  conclusion === CANCELLED && (runner ?? NO_RUNNER) === NO_RUNNER;

/**
 * Tells whether a failed run failed solely because some jobs never got a runner, which makes
 * rerunning them safe.
 * @internal
 */
export const onlyUnacquired = ({ conclusion, jobs }: FinishedRun): boolean =>
  conclusion === FAILURE &&
  pipe(jobs, Arr.some(unacquired)) &&
  !pipe(
    jobs,
    Arr.some(
      (one) => one.conclusion === FAILURE || (one.conclusion === CANCELLED && !unacquired(one)),
    ),
  );

/**
 * Workspace waiting for release, with its manifest and whether it goes to npm.
 * @internal
 */
export interface Due {
  readonly directory: string;
  readonly manifest: VersionedPackageJson;
  readonly npm: boolean;
}

/**
 * Turns the workspaces due for release into ordering steps, each waiting on the npm-bound siblings
 * it depends on.
 * @internal
 */
export const stepsOf = (due: readonly Due[]): readonly Step[] =>
  pipe(
    due,
    Arr.map(({ directory, manifest }): Step => {
      const wanted = workspaceDependencies(manifest);
      return {
        directory,
        needs: pipe(
          due,
          Arr.filter((other) => other.npm && Arr.contains(wanted, other.manifest.name)),
          Arr.map((other) => other.directory),
        ),
      };
    }),
  );

/** Local alias of the Schema tagged error constructor used to declare the publish failure. */
const taggedError = Schema.TaggedError;

/** @internal */
export class PublishFailed extends taggedError<PublishFailed, { readonly brand: unique symbol }>()(
  "PublishFailed",
  { message: Schema.String },
) {}

/**
 * Starts the publish workflow for one workspace at a ref and returns the id of the run it created.
 */
const dispatch = Effect.fn("publish.dispatch")(function* dispatch(
  repository: string,
  ref: string,
  directory: string,
) {
  const output = yield* outputOf({
    command: "gh",
    args: [
      "api",
      "--method",
      "POST",
      `repos/${repository}/actions/workflows/${WORKFLOW}/dispatches`,
      "-f",
      `ref=${ref}`,
      "-f",
      `inputs[workspace]=${directory}`,
      "-F",
      "return_run_details=true",
    ],
  });
  const run = yield* Schema.decodeEffect(Dispatched)(output);
  yield* Effect.logInfo(`publishing ${directory}: ${run.html_url}`);
  return run.workflow_run_id;
});

/** Fetches the status of a workflow run, retrying transient failures of the API call. */
const stateOf = Effect.fn("publish.state")(function* stateOf(repository: string, id: number) {
  return yield* outputOf({
    command: "gh",
    args: [
      "api",
      `repos/${repository}/actions/runs/${String(id)}`,
      "--jq",
      "{status, conclusion, run_attempt}",
    ],
  }).pipe(
    Effect.flatMap(Schema.decodeEffect(RunState)),
    Effect.retry({ schedule: Schedule.spaced(WATCH_INTERVAL), times: WATCH_RETRIES }),
  );
});

/** Polls a workflow run until it has completed an attempt newer than the one already seen. */
const completedAfter = Effect.fn("publish.completedAfter")(function* completedAfter(
  repository: string,
  id: number,
  previous: number,
) {
  return yield* stateOf(repository, id).pipe(
    Effect.repeat({
      schedule: Schedule.spaced(WATCH_INTERVAL),
      until: ({ status, run_attempt: current }) => status === COMPLETED && current > previous,
    }),
  );
});

/** Fetches the jobs of a workflow run. */
const jobsOf = Effect.fn("publish.jobs")(function* jobsOf(repository: string, id: number) {
  const output = yield* outputOf({
    command: "gh",
    args: ["api", `repos/${repository}/actions/runs/${String(id)}/jobs?per_page=100`],
  });
  const { jobs } = yield* Schema.decodeEffect(Jobs)(output);
  return jobs;
});

/** Asks GitHub to rerun the failed jobs of a run whose jobs never got a runner. */
const rerun = Effect.fn("publish.rerun")(function* rerun(repository: string, id: number) {
  yield* Effect.logWarning(`no runner took a job of run ${String(id)}, re-running it`);
  yield* outputOf({
    command: "gh",
    args: [
      "api",
      "--method",
      "POST",
      `repos/${repository}/actions/runs/${String(id)}/rerun-failed-jobs`,
    ],
  });
});

/** Waits for the next attempt of a run to finish and reruns it when only unacquired jobs failed. */
const attempt = Effect.fn("publish.attempt")(function* attempt(
  repository: string,
  id: number,
  previous: number,
) {
  const finished = yield* completedAfter(repository, id, previous);
  const jobs = yield* jobsOf(repository, id);
  const retried = onlyUnacquired({ conclusion: finished.conclusion, jobs });
  if (retried) {
    yield* rerun(repository, id);
  }
  return { retried, attempt: finished.run_attempt, conclusion: finished.conclusion };
});

/** Follows a dispatched run through any reruns and tells whether it finally succeeded. */
const watch = Effect.fn("publish.watch")(function* watch(repository: string, id: number) {
  const previous = yield* Ref.make(NO_ATTEMPT);
  const last = yield* Ref.get(previous).pipe(
    Effect.flatMap((done) => attempt(repository, id, done)),
    Effect.tap(({ attempt: done }) => Ref.set(previous, done)),
    Effect.repeat({ until: ({ retried }) => !retried }),
  );
  return last.conclusion === SUCCESS;
});

/** Resolves the commit a ref currently points to on GitHub. */
const headOf = Effect.fn("publish.headOf")(function* headOf(repository: string, ref: string) {
  const sha = yield* outputOf({
    command: "gh",
    args: ["api", `repos/${repository}/commits/${ref}`, "--jq", ".sha"],
  });
  return Str.trim(sha);
});

/**
 * Tells whether the ref has advanced past the commit this release started from, meaning a newer
 * release will publish instead.
 */
const movedOn = Effect.fn("publish.movedOn")(function* movedOn(repository: string, ref: string) {
  const planned = yield* Config.String("GITHUB_SHA");
  const head = yield* headOf(repository, ref);
  return head !== planned;
});

/**
 * Publishes one workspace through the workflow and reports success, skipping it when the ref has
 * moved on.
 */
const publishOne = Effect.fn("publish.one")(function* publishOne(
  repository: string,
  ref: string,
  directory: string,
) {
  const superseded = yield* movedOn(repository, ref);
  if (superseded) {
    yield* Effect.logWarning(
      `not dispatching ${directory}: ${ref} has moved on, and the release of its newer commit publishes it.`,
    );
    return false;
  }
  const id = yield* dispatch(repository, ref, directory);
  return yield* watch(repository, id);
});

/**
 * Publishes the due workspaces in dependency order and fails naming those that did not publish,
 * unless a newer commit supersedes this release.
 * @internal
 */
export const publishInOrder = Effect.fn("publish.publishInOrder")(function* publishInOrder(
  ref: string,
  due: readonly Due[],
) {
  const repository = yield* Config.String("GITHUB_REPOSITORY");
  const finished = yield* inDependencyOrder(stepsOf(due), (directory) =>
    publishOne(repository, ref, directory),
  );
  const unfinished = pipe(
    finished,
    Arr.filter(({ outcome }) => outcome !== "succeeded"),
  );
  if (Arr.isReadonlyArrayEmpty(unfinished)) {
    return yield* Effect.void;
  }
  const names = pipe(
    unfinished,
    Arr.map(({ directory, outcome }) => `${directory} (${outcome})`),
    Arr.join(", "),
  );
  const superseded = yield* movedOn(repository, ref);
  if (superseded) {
    return yield* Effect.logWarning(
      `not published by this release: ${names}. ${ref} has moved on, and the release of its newer commit publishes them.`,
    );
  }
  return yield* PublishFailed.make({ message: `not published: ${names}` });
});
