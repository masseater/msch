import { outputOf } from "@r_masseater/node-repo/github-workflow";
import type { VersionedPackageJson } from "@r_masseater/node-repo/kestrion";
import { Array as Arr, Config, Effect, Ref, Schedule, Schema, String as Str, pipe } from "effect";

import { workspaceDependencies } from "./dependencies.ts";
import type { Step } from "./order.ts";
import { inDependencyOrder } from "./order.ts";

/** @hime5 msch.dispatch.workflow File name of the GitHub Actions workflow that publishes one workspace. */
const WORKFLOW = "publish.yml";

/** @hime5 msch.dispatch.watch-interval Pause between polls of a dispatched publish run's status. */
const WATCH_INTERVAL = "30 seconds";

/** @hime5 msch.dispatch.watch-retries How many times a failed status poll is retried before watching gives up. */
const WATCH_RETRIES = 10;

/** @hime5 msch.dispatch.completed-status Run status GitHub reports once a workflow run has finished. */
const COMPLETED = "completed";

/** @hime5 msch.dispatch.success-conclusion Run conclusion GitHub reports when every job succeeded. */
const SUCCESS = "success";

/** @hime5 msch.dispatch.failure-conclusion Run or job conclusion GitHub reports when something failed. */
const FAILURE = "failure";

/** @hime5 msch.dispatch.cancelled-conclusion Job conclusion GitHub reports when a job was cancelled, including when no runner ever picked it up. */
const CANCELLED = "cancelled";

/** @hime5 msch.dispatch.no-runner Runner id GitHub gives a job that no runner acquired. */
const NO_RUNNER = 0;

/** @hime5 msch.dispatch.no-attempt Attempt number before the first run attempt, so the first completed attempt counts as new. */
const NO_ATTEMPT = 0;

const Dispatched = Schema.fromJsonString(
  Schema.Struct({ workflow_run_id: Schema.Finite, html_url: Schema.String }),
);

const RunState = Schema.fromJsonString(
  Schema.Struct({
    status: Schema.String,
    conclusion: Schema.NullOr(Schema.String),
    run_attempt: Schema.Finite,
  }),
);

const Job = Schema.Struct({
  conclusion: Schema.NullOr(Schema.String),
  runner_id: Schema.NullOr(Schema.Finite),
});

const Jobs = Schema.fromJsonString(Schema.Struct({ jobs: Schema.Array(Job) }));

/** @internal */
export interface FinishedRun {
  readonly conclusion: string | null;
  readonly jobs: readonly (typeof Job.Type)[];
}

const unacquired = ({ conclusion, runner_id: runner }: typeof Job.Type): boolean =>
  conclusion === CANCELLED && (runner ?? NO_RUNNER) === NO_RUNNER;

/** @internal */
export const onlyUnacquired = ({ conclusion, jobs }: FinishedRun): boolean =>
  conclusion === FAILURE &&
  pipe(jobs, Arr.some(unacquired)) &&
  !pipe(
    jobs,
    Arr.some(
      (one) => one.conclusion === FAILURE || (one.conclusion === CANCELLED && !unacquired(one)),
    ),
  );

/** @internal */
export interface Due {
  readonly directory: string;
  readonly manifest: VersionedPackageJson;
  readonly npm: boolean;
}

/** @internal */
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

const taggedError = Schema.TaggedError;

/** @internal */
export class PublishFailed extends taggedError<PublishFailed, { readonly brand: unique symbol }>()(
  "PublishFailed",
  { message: Schema.String },
) {}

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

const jobsOf = Effect.fn("publish.jobs")(function* jobsOf(repository: string, id: number) {
  const output = yield* outputOf({
    command: "gh",
    args: ["api", `repos/${repository}/actions/runs/${String(id)}/jobs?per_page=100`],
  });
  const { jobs } = yield* Schema.decodeEffect(Jobs)(output);
  return jobs;
});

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

const watch = Effect.fn("publish.watch")(function* watch(repository: string, id: number) {
  const previous = yield* Ref.make(NO_ATTEMPT);
  const last = yield* Ref.get(previous).pipe(
    Effect.flatMap((done) => attempt(repository, id, done)),
    Effect.tap(({ attempt: done }) => Ref.set(previous, done)),
    Effect.repeat({ until: ({ retried }) => !retried }),
  );
  return last.conclusion === SUCCESS;
});

const headOf = Effect.fn("publish.headOf")(function* headOf(repository: string, ref: string) {
  const sha = yield* outputOf({
    command: "gh",
    args: ["api", `repos/${repository}/commits/${ref}`, "--jq", ".sha"],
  });
  return Str.trim(sha);
});

const movedOn = Effect.fn("publish.movedOn")(function* movedOn(repository: string, ref: string) {
  const planned = yield* Config.String("GITHUB_SHA");
  const head = yield* headOf(repository, ref);
  return head !== planned;
});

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

/** @internal */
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
