import { outputOf } from "@r_masseater/node-repo/github-workflow";
import type { VersionedPackageJson } from "@r_masseater/node-repo/kestrion";
import {
  Array as Arr,
  Config,
  Effect,
  Option,
  Ref,
  Schedule,
  Schema,
  String as Str,
  pipe,
} from "effect";

import { changedDependencies, workspaceDependencies } from "./dependencies.ts";
import { repositoryOf } from "./existence.ts";
import type { Step } from "./order.ts";
import { wavesOf } from "./order.ts";
import { pendingDue } from "./plan.ts";

/** @hime5 msch.dispatch.workflow */
const WORKFLOW = "publish.yml";

/** @hime5 msch.dispatch.watch-interval */
const WATCH_INTERVAL = "30 seconds";

/** @hime5 msch.dispatch.watch-retries */
const WATCH_RETRIES = 10;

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

/** @hime5 msch.dispatch.no-attempt */
const NO_ATTEMPT = 0;

/** @hime5 msch.dispatch.remaining-wave-offset */
const REMAINING_WAVE_OFFSET = 2;

/** @hime5 msch.dispatch.run-name */
export const RUN_NAME_PREFIX = "publish ";

/** @hime5 msch.dispatch.dispatched */
const Dispatched = Schema.fromJsonString(
  Schema.Struct({ workflow_run_id: Schema.Finite, html_url: Schema.String }),
);

/** @hime5 msch.dispatch.run-state */
const RunState = Schema.fromJsonString(
  Schema.Struct({
    status: Schema.String,
    conclusion: Schema.NullOr(Schema.String),
    run_attempt: Schema.Finite,
  }),
);

/** @hime5 msch.dispatch.publish-run */
const PublishRun = Schema.Struct({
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
export const startedAlready =
  ({ runs, head }: Started) =>
  (directory: string): boolean =>
    pipe(
      runs,
      Arr.some(
        (run) =>
          run.display_title === `${RUN_NAME_PREFIX}${directory}` &&
          (run.status !== COMPLETED || (run.conclusion === FAILURE && run.head_sha === head)),
      ),
    );

/**
 * @hime5 msch.dispatch.due
 * @internal
 */
export interface Due {
  readonly directory: string;
  readonly manifest: VersionedPackageJson;
  readonly npm: boolean;
}

/**
 * @hime5 msch.dispatch.dispatched-run
 * @internal
 */
export interface DispatchedRun {
  readonly directory: string;
  readonly id: number;
  readonly url: string;
}

/**
 * @hime5 msch.dispatch.options
 * @internal
 */
export interface DispatchOptions {
  readonly ref: string;
  readonly due: readonly Due[];
  readonly wait: boolean;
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

const publishingOf = (due: readonly Due[]): readonly Due[] =>
  pipe(
    due,
    Arr.filter(({ npm }) => npm),
  );

const dependsOnAny =
  (names: readonly string[]) =>
  ({ manifest }: Due): boolean =>
    pipe(
      workspaceDependencies(manifest),
      Arr.some((name) => Arr.contains(names, name)),
    );

const spread = (steps: readonly Step[], held: readonly string[]): readonly string[] => {
  const more = pipe(
    steps,
    Arr.filter(
      ({ directory, needs }) =>
        !Arr.contains(held, directory) &&
        pipe(
          needs,
          Arr.some((need) => Arr.contains(held, need)),
        ),
    ),
    Arr.map(({ directory }) => directory),
  );
  if (Arr.isReadonlyArrayEmpty(more)) {
    return held;
  }
  return spread(steps, [...held, ...more]);
};

/** @internal */
export const heldBack = (due: readonly Due[], changed: readonly string[]): readonly string[] => {
  const publishing = publishingOf(due);
  const pinning = pipe(
    publishing,
    Arr.filter(dependsOnAny(changed)),
    Arr.map(({ directory }) => directory),
  );
  return spread(stepsOf(publishing), pinning);
};

const pinnedNames = (due: readonly Due[]): readonly string[] => {
  const publishing = publishingOf(due);
  const published = pipe(
    publishing,
    Arr.map(({ manifest }) => manifest.name),
  );
  return pipe(
    publishing,
    Arr.flatMap(({ manifest }) => workspaceDependencies(manifest)),
    Arr.dedupe,
    Arr.filter((name) => !Arr.contains(published, name)),
  );
};

const releasable = Effect.fn(function* releasable(ref: string, due: readonly Due[]) {
  const changed = yield* changedDependencies(ref, pinnedNames(due));
  const held = heldBack(due, changed);
  if (Arr.isReadonlyArrayNonEmpty(held)) {
    yield* Effect.logInfo(
      `not dispatching ${Arr.join(held, ", ")}: ${Arr.join(changed, ", ")} changed since their last release, and their versions on npm lack those changes. These wait until the release pull request that raises them is merged and they are published.`,
    );
  }
  return pipe(
    due,
    Arr.filter(({ directory }) => !Arr.contains(held, directory)),
  );
});

const taggedError = Schema.TaggedError;

/** @internal */
export class PublishFailed extends taggedError<PublishFailed, { readonly brand: unique symbol }>()(
  "PublishFailed",
  { message: Schema.String },
) {}

const dispatch = Effect.fn(function* dispatch(repository: string, ref: string, directory: string) {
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
  return { directory, id: run.workflow_run_id, url: run.html_url } satisfies DispatchedRun;
});

const stateOf = Effect.fn(function* stateOf(repository: string, id: number) {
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

const completedAfter = Effect.fn(function* completedAfter(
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

const jobsOf = Effect.fn(function* jobsOf(repository: string, id: number) {
  const output = yield* outputOf({
    command: "gh",
    args: ["api", `repos/${repository}/actions/runs/${String(id)}/jobs?per_page=100`],
  });
  const { jobs } = yield* Schema.decodeEffect(Jobs)(output);
  return jobs;
});

const rerun = Effect.fn(function* rerun(repository: string, id: number) {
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

const attempt = Effect.fn(function* attempt(repository: string, id: number, previous: number) {
  const finished = yield* completedAfter(repository, id, previous);
  const jobs = yield* jobsOf(repository, id);
  const retried = onlyUnacquired({ conclusion: finished.conclusion, jobs });
  if (retried) {
    yield* rerun(repository, id);
  }
  return { retried, attempt: finished.run_attempt, conclusion: finished.conclusion };
});

const watch = Effect.fn(function* watch(repository: string, id: number) {
  const previous = yield* Ref.make(NO_ATTEMPT);
  const last = yield* Ref.get(previous).pipe(
    Effect.flatMap((done) => attempt(repository, id, done)),
    Effect.tap(({ attempt: done }) => Ref.set(previous, done)),
    Effect.repeat({ until: ({ retried }) => !retried }),
  );
  return last.conclusion === SUCCESS;
});

const headOf = Effect.fn(function* headOf(repository: string, ref: string) {
  const sha = yield* outputOf({
    command: "gh",
    args: ["api", `repos/${repository}/commits/${ref}`, "--jq", ".sha"],
  });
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
  const output = yield* outputOf({
    command: "gh",
    args: ["api", `repos/${repository}/actions/workflows/${WORKFLOW}/runs?per_page=100`],
  });
  const { workflow_runs: runs } = yield* Schema.decodeEffect(PublishRuns)(output);
  return runs;
});

const notStarted = Effect.fn(function* notStarted(
  repository: string,
  ref: string,
  wave: readonly string[],
) {
  const [runs, head] = yield* Effect.all([publishRunsOf(repository), headOf(repository, ref)], {
    concurrency: "unbounded",
  });
  const isStarted = startedAlready({ runs, head });
  const started = pipe(wave, Arr.filter(isStarted));
  const waiting = pipe(
    wave,
    Arr.filter((directory) => !isStarted(directory)),
  );
  if (Arr.isReadonlyArrayNonEmpty(started)) {
    yield* Effect.logInfo(
      `not dispatching ${Arr.join(started, ", ")}: a publish run of it is still going, or failed on this commit`,
    );
  }
  return waiting;
});

const dispatchWave = Effect.fn(function* dispatchWave(
  repository: string,
  ref: string,
  wave: readonly string[],
) {
  return yield* Effect.forEach(wave, (directory) => dispatch(repository, ref, directory), {
    concurrency: "unbounded",
  });
});

const watchWave = Effect.fn(function* watchWave(
  repository: string,
  runs: readonly DispatchedRun[],
) {
  return yield* Effect.forEach(
    runs,
    ({ directory, id }) =>
      watch(repository, id).pipe(Effect.map((succeeded) => ({ directory, succeeded }))),
    { concurrency: "unbounded" },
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

/** @hime5 msch.dispatch.first-wave */
interface FirstWave {
  readonly repository: string;
  readonly ref: string;
  readonly first: readonly string[];
  readonly rest: readonly (readonly string[])[];
}

const dispatchFirstWave = Effect.fn(function* dispatchFirstWave({
  repository,
  ref,
  first,
  rest,
}: FirstWave) {
  if (yield* movedOn(repository, ref)) {
    yield* Effect.logWarning(
      `not dispatching: ${ref} has moved on, and the release of its newer commit publishes it.`,
    );
    return [] satisfies readonly DispatchedRun[];
  }
  const waiting = yield* notStarted(repository, ref, first);
  const dispatched = yield* dispatchWave(repository, ref, waiting);
  if (Arr.isReadonlyArrayNonEmpty(rest)) {
    yield* Effect.logInfo(
      `remaining waves after this wave publishes (${describeRemainingWaves(rest)}). Each publish run that succeeds starts the release workflow again, which dispatches the next wave.`,
    );
  }
  return dispatched;
});

const failedDirectoriesOf = (
  outcomes: readonly Readonly<{ directory: string; succeeded: boolean }>[],
): readonly string[] =>
  pipe(
    outcomes,
    Arr.filter(({ succeeded }) => !succeeded),
    Arr.map(({ directory }) => directory),
  );

const failOrSupersede = Effect.fn(function* failOrSupersede(
  repository: string,
  ref: string,
  failed: readonly string[],
) {
  const names = Arr.join(failed, ", ");
  if (yield* movedOn(repository, ref)) {
    yield* Effect.logWarning(
      `not published by this release: ${names}. ${ref} has moved on, and the release of its newer commit publishes them.`,
    );
    return false;
  }
  return yield* PublishFailed.make({ message: `not published: ${names}` });
});

const checkWaveResult = Effect.fn(function* checkWaveResult(
  repository: string,
  ref: string,
  runs: readonly DispatchedRun[],
) {
  const outcomes = yield* watchWave(repository, runs);
  const failed = failedDirectoriesOf(outcomes);
  if (Arr.isReadonlyArrayEmpty(failed)) {
    return true;
  }
  return yield* failOrSupersede(repository, ref, failed);
});

const runWaitingWave = Effect.fn(function* runWaitingWave(
  repository: string,
  ref: string,
  wave: readonly string[],
) {
  if (yield* movedOn(repository, ref)) {
    const names = Arr.join(wave, ", ");
    yield* Effect.logWarning(
      `not dispatching ${names}: ${ref} has moved on, and the release of its newer commit publishes them.`,
    );
    return { continueNext: false, runs: [] as readonly DispatchedRun[] };
  }
  const runs = yield* dispatchWave(repository, ref, wave);
  const continueNext = yield* checkWaveResult(repository, ref, runs);
  return { continueNext, runs };
});

const dispatchAllWaves = Effect.fn(function* dispatchAllWaves(
  repository: string,
  ref: string,
  waves: readonly (readonly string[])[],
) {
  const dispatched: DispatchedRun[] = [];
  for (const wave of waves) {
    const { continueNext, runs } = yield* runWaitingWave(repository, ref, wave);
    dispatched.push(...runs);
    if (!continueNext) {
      return dispatched;
    }
  }
  return dispatched;
});

/** @internal */
export const publishInWaves = Effect.fn(function* publishInWaves({
  ref,
  due,
  wait,
}: DispatchOptions) {
  const waves = yield* wavesOf(stepsOf(due));
  return yield* Arr.matchLeft(waves, {
    onEmpty: () =>
      Effect.logInfo("no workspace waits to be published").pipe(
        Effect.as([] satisfies readonly DispatchedRun[]),
      ),
    onNonEmpty: (first, rest) =>
      repositoryOf.pipe(
        Effect.flatMap((repository) => {
          if (wait) {
            return dispatchAllWaves(repository, ref, [first, ...rest]);
          }
          return dispatchFirstWave({ repository, ref, first, rest });
        }),
      ),
  });
});

/**
 * @hime5 msch.dispatch.request
 * @internal
 */
export interface DispatchRequest {
  readonly ref: string;
  readonly wait: boolean;
}

/** @internal */
export const dispatchPending = Effect.fn(function* dispatchPending({ ref, wait }: DispatchRequest) {
  const due = yield* pendingDue();
  const ready = yield* releasable(ref, due);
  yield* publishInWaves({ ref, due: ready, wait });
});
