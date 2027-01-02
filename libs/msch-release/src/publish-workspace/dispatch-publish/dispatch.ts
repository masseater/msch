import { RUN_NAME_PREFIX } from "@r_masseater/msch-vocabulary";
import { run } from "@r_masseater/node-repo/process";
import { Array as Arr, Config, Effect, Option, Schema, String as Str, pipe } from "effect";

import { checkedOutCommit } from "#/publish-workspace/checked-out-commit.ts";
import { graphTasks, listedIn } from "#/publish-workspace/graph.ts";
import { repositoryOf } from "#/publish-workspace/read-registry/index.ts";

import { stepsOf } from "./due.ts";
import type { Due } from "./due.ts";
import { wavesOf } from "./order.ts";
import { passedVerify } from "./passed-verify.ts";
import { readyAmong } from "./ready.ts";

/** @hime5 msch.dispatch.workflow */
const WORKFLOW = "publish.yml";

/** @hime5 msch.dispatch.completed-status */
const COMPLETED = "completed";

/** @hime5 msch.dispatch.success-conclusion */
const SUCCESS = "success";

/** @hime5 msch.dispatch.failure-conclusion */
const FAILURE = "failure";

/** @hime5 msch.dispatch.cancelled-conclusion */
const CANCELLED = "cancelled";

/** @hime5 msch.dispatch.no-runner */
const NO_RUNNER = 0;

/** @hime5 msch.dispatch.last-attempt */
const LAST_ATTEMPT = 20;

/** @hime5 msch.dispatch.remaining-wave-offset */
const REMAINING_WAVE_OFFSET = 2;

/** @hime5 msch.dispatch.dispatched */
const Dispatched = Schema.fromJsonString(Schema.Struct({ html_url: Schema.String }));

/** @hime5 msch.dispatch.publish-run */
const PublishRun = Schema.Struct({
  id: Schema.Finite,
  run_attempt: Schema.Finite,
  display_title: Schema.String,
  status: Schema.String,
  conclusion: Schema.NullOr(Schema.String),
  head_sha: Schema.String,
});

/** @hime5 msch.dispatch.publish-runs */
const PublishRuns = Schema.fromJsonString(
  Schema.Struct({ workflow_runs: Schema.Array(PublishRun) }),
);

/** @hime5 msch.dispatch.job */
const Job = Schema.Struct({
  conclusion: Schema.NullOr(Schema.String),
  runner_id: Schema.NullOr(Schema.Finite),
});

/** @hime5 msch.dispatch.jobs */
const Jobs = Schema.fromJsonString(Schema.Struct({ jobs: Schema.Array(Job) }));

/**
 * @hime5 msch.dispatch.finished-run
 * @internal
 */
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

/**
 * @hime5 msch.dispatch.started
 * @internal
 */
export interface Started {
  readonly runs: readonly (typeof PublishRun.Type)[];
  readonly head: string;
}

/** @internal */
export const unpublishedRunOf =
  ({ runs, head }: Started) =>
  (directory: string): Option.Option<typeof PublishRun.Type> =>
    pipe(
      runs,
      Arr.findFirst(
        ({ display_title: title, head_sha: sha }) =>
          sha === head && title === `${RUN_NAME_PREFIX}${directory}`,
      ),
      Option.filter(({ status, conclusion }) => status !== COMPLETED || conclusion !== SUCCESS),
    );

const dispatch = Effect.fn(function* dispatch(repository: string, ref: string, directory: string) {
  const output = yield* run("gh", [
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
  ]);
  const { html_url: url } = yield* Schema.decodeEffect(Dispatched)(output);
  yield* Effect.logInfo(`publishing ${directory}: ${url}`);
});

const jobsOf = Effect.fn(function* jobsOf(repository: string, id: number) {
  const output = yield* run("gh", [
    "api",
    `repos/${repository}/actions/runs/${String(id)}/jobs?per_page=100`,
  ]);
  const { jobs } = yield* Schema.decodeEffect(Jobs)(output);
  return jobs;
});

const rerun = Effect.fn(function* rerun(repository: string, id: number) {
  yield* Effect.logWarning(`no runner took a job of run ${String(id)}, re-running it`);
  yield* run("gh", [
    "api",
    "--method",
    "POST",
    `repos/${repository}/actions/runs/${String(id)}/rerun-failed-jobs`,
  ]);
});

const retriedUnacquired = Effect.fn(function* retriedUnacquired(
  repository: string,
  { id, conclusion, run_attempt: done }: typeof PublishRun.Type,
) {
  if (conclusion !== FAILURE || done >= LAST_ATTEMPT) {
    return false;
  }
  const jobs = yield* jobsOf(repository, id);
  const retried = onlyUnacquired({ conclusion, jobs });
  if (retried) {
    yield* rerun(repository, id);
  }
  return retried;
});

const headOf = Effect.fn(function* headOf(repository: string, ref: string) {
  const sha = yield* run("gh", ["api", `repos/${repository}/commits/${ref}`, "--jq", ".sha"]);
  return Str.trim(sha);
});

const movedOn = Effect.fn(function* movedOn(repository: string, ref: string) {
  const planned = yield* Config.option(Config.String("GITHUB_SHA"));
  const sha = pipe(planned, Option.filter(Str.isNonEmpty));
  if (Option.isNone(sha)) {
    return false;
  }
  const head = yield* headOf(repository, ref);
  return head !== sha.value;
});

const publishRunsOf = Effect.fn(function* publishRunsOf(repository: string) {
  const output = yield* run("gh", [
    "api",
    `repos/${repository}/actions/workflows/${WORKFLOW}/runs?per_page=100`,
  ]);
  const { workflow_runs: runs } = yield* Schema.decodeEffect(PublishRuns)(output);
  return runs;
});

const leaveOrRetry = Effect.fn(function* leaveOrRetry(
  repository: string,
  unpublished: typeof PublishRun.Type,
) {
  const retried = yield* retriedUnacquired(repository, unpublished);
  if (!retried) {
    const directory = Str.slice(RUN_NAME_PREFIX.length)(unpublished.display_title);
    yield* Effect.logInfo(
      `not dispatching ${directory}: its newest publish run on this commit still goes or ended without success`,
    );
  }
});

const notStarted = Effect.fn(function* notStarted(
  repository: string,
  ref: string,
  wave: readonly string[],
) {
  const [runs, head] = yield* Effect.all([publishRunsOf(repository), headOf(repository, ref)], {
    concurrency: "unbounded",
  });
  const unpublishedRun = unpublishedRunOf({ runs, head });
  yield* Effect.forEach(
    pipe(wave, Arr.map(unpublishedRun), Arr.getSomes),
    (unpublished) => leaveOrRetry(repository, unpublished),
    { concurrency: "unbounded", discard: true },
  );
  return pipe(
    wave,
    Arr.filter((directory) => Option.isNone(unpublishedRun(directory))),
  );
});

const describeRemainingWaves = (remaining: readonly (readonly string[])[]): string =>
  pipe(
    remaining,
    Arr.map(
      (wave, index) => `wave ${String(index + REMAINING_WAVE_OFFSET)}: ${Arr.join(wave, ", ")}`,
    ),
    Arr.join("; "),
  );

const startWave = Effect.fn(function* startWave(
  ref: string,
  first: readonly string[],
  rest: readonly (readonly string[])[],
) {
  const repository = yield* repositoryOf;
  if (yield* movedOn(repository, ref)) {
    yield* Effect.logWarning(
      `not dispatching: ${ref} has moved on, and the release of its newer commit publishes it.`,
    );
    return;
  }
  const waiting = yield* notStarted(repository, ref, first);
  yield* Effect.forEach(waiting, (directory) => dispatch(repository, ref, directory), {
    concurrency: "unbounded",
    discard: true,
  });
  if (Arr.isReadonlyArrayNonEmpty(rest)) {
    yield* Effect.logInfo(
      `remaining waves after this wave publishes (${describeRemainingWaves(rest)}). Each publish run starts the release workflow again when it ends, which dispatches the next wave.`,
    );
  }
});

/** @internal */
export const startFirstWave = Effect.fn(function* startFirstWave(ref: string, due: readonly Due[]) {
  const waves = yield* wavesOf(stepsOf(due));
  yield* Arr.matchLeft(waves, {
    onEmpty: () => Effect.logInfo("no workspace waits to be published"),
    onNonEmpty: (first, rest) => startWave(ref, first, rest),
  });
});

/** @internal */
export const dispatchPending = Effect.fn(function* dispatchPending(ref: string) {
  const commit = yield* checkedOutCommit;
  const passed = yield* passedVerify(commit);
  if (!passed) {
    yield* Effect.logInfo(
      `not dispatching: the job verify has not passed on ${commit}. A run of it that passes starts the release workflow again.`,
    );
    return;
  }
  const graph = yield* graphTasks;
  const workspaces = yield* listedIn(graph);
  const due = yield* readyAmong(ref, workspaces);
  yield* startFirstWave(ref, due);
});
